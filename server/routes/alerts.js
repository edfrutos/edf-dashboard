/**
 * /api/alerts: estado de los avisos por correo y Telegram, y envío de un mensaje de prueba.
 */
import { Router } from 'express';
import { AlertMonitor } from '../services/alertMonitor.js';
import { DEFAULT_ALERTS_HISTORY_FILE } from '../services/alertHistory.js';
import { DEFAULT_ALERTS_STATE_FILE, getAlertSettings } from '../services/alerts.js';
import { getChannels } from '../services/notifiers.js';
import { fetchDashboardDomains } from './domains.js';
import { metricsSampler, wordpressScanner, xmlApiConfigured } from './server.js';
import { hasXmlApi, primaryServer, requireOwnHeader, serverRegistry } from '../services/servers.js';
import { getPanelCertificate } from '../services/sslCertificate.js';

export const alertsRouter = Router();

const CHANNEL_LABEL = { telegram: 'Telegram', email: 'correo' };

/** Sin canales hasta que el punto de entrada llama a startAlerts() */
let monitor = new AlertMonitor({ channels: [], fetchDomains: fetchDashboardDomains });

/** Monitores de los servidores añadidos, por id. Comparten canales e historial con el principal. */
const extraMonitors = new Map();

export async function startServerAlerts(server, sampler, stateFile = null, wordpress = null) {
  if (!monitor.enabled) return;
  const { id } = server;
  const extra = new AlertMonitor({
    channels: monitor.channels,
    fetchDomains: () => fetchDashboardDomains(serverRegistry.get(id) ?? server),
    fetchPanelCert: () => getPanelCertificate(serverRegistry.get(id) ?? server),
    settings: monitor.settings,
    stateFile,
    history: monitor.history,
  });
  // Hasta la primera consulta no se sabe el hostname: mejor el nombre que le puso el usuario
  extra.hostname = server.name;
  extraMonitors.set(id, extra);
  await extra.start({ sampler, serverChecks: hasXmlApi(server), wordpress });
}

export async function stopServerAlerts(id) {
  const extra = extraMonitors.get(id);
  if (!extra) return;
  extraMonitors.delete(id);
  extra.stop();
  await extra.queue;
  await extra.tracker.writing;
}

/** Aviso de algo hecho desde el panel en un servidor (por los canales y al historial) */
export function notifyAction(serverId, title, lines) {
  return (extraMonitors.get(serverId) ?? monitor).sendNotice(title, lines);
}

/** Solo para tests */
export function setAlertMonitor(m) {
  monitor = m;
}

/**
 * Arranca los avisos si hay algún canal configurado. Llamar antes de startMetricsSampler()
 * para no perderse la primera comprobación del servidor.
 */
export async function startAlerts({
  env = process.env,
  stateFile = DEFAULT_ALERTS_STATE_FILE,
  historyFile = DEFAULT_ALERTS_HISTORY_FILE,
} = {}) {
  monitor.stop();
  monitor = new AlertMonitor({
    channels: getChannels(env),
    // Sin argumentos: el servidor principal
    fetchDomains: () => fetchDashboardDomains(),
    fetchPanelCert: () => getPanelCertificate(primaryServer()),
    settings: getAlertSettings(env),
    stateFile,
    historyFile,
  });
  if (!monitor.enabled) {
    console.log('[alerts] Sin TELEGRAM_* ni ALERT_EMAIL_TO: avisos fuera del panel desactivados');
    return monitor;
  }
  const serverChecks = xmlApiConfigured();
  await monitor.start({ sampler: metricsSampler, serverChecks, wordpress: wordpressScanner });
  console.log(
    `[alerts] Avisos por ${monitor.channels.map((c) => CHANNEL_LABEL[c.name] ?? c.name).join(' y ')}` +
      (serverChecks ? '' : ' (solo certificados: sin PLESK_USER/PLESK_PASSWORD no hay datos del servidor)'),
  );
  return monitor;
}

alertsRouter.get('/', (_, res) => {
  const status = monitor.status();
  if (extraMonitors.size === 0) return res.json(status);
  // Con varios servidores, cada aviso activo dice de cuál es
  const active = [monitor, ...extraMonitors.values()].flatMap((m) => m.tracker.list().map((a) => ({ ...a, host: m.hostname })));
  res.json({ ...status, active });
});

/** Mensaje de prueba */
alertsRouter.post('/test', requireOwnHeader, async (req, res) => {
  if (!monitor.enabled) {
    return res.status(409).json({ error: 'No channels', message: 'No hay ningún canal configurado (TELEGRAM_* o ALERT_EMAIL_TO)' });
  }
  const { results, retryInMs } = await monitor.sendTest();
  if (retryInMs) {
    res.set('Retry-After', String(Math.ceil(retryInMs / 1000)));
    return res.status(429).json({ error: 'Too many requests', message: `Espera ${Math.ceil(retryInMs / 1000)} s antes de otra prueba` });
  }
  res.json({ results });
});
