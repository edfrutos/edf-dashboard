/**
 * /api/alerts: estado de los avisos por correo y Telegram, y envío de un mensaje de prueba.
 */
import { Router } from 'express';
import { AlertMonitor } from '../services/alertMonitor.js';
import { DEFAULT_ALERTS_HISTORY_FILE } from '../services/alertHistory.js';
import { DEFAULT_ALERTS_STATE_FILE, getAlertSettings } from '../services/alerts.js';
import { getChannels } from '../services/notifiers.js';
import { fetchDashboardDomains } from './domains.js';
import { metricsSampler, xmlApiConfigured } from './server.js';

export const alertsRouter = Router();

const CHANNEL_LABEL = { telegram: 'Telegram', email: 'correo' };

/** Sin canales hasta que el punto de entrada llama a startAlerts() */
let monitor = new AlertMonitor({ channels: [], fetchDomains: fetchDashboardDomains });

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
    fetchDomains: fetchDashboardDomains,
    settings: getAlertSettings(env),
    stateFile,
    historyFile,
  });
  if (!monitor.enabled) {
    console.log('[alerts] Sin TELEGRAM_* ni ALERT_EMAIL_TO: avisos fuera del panel desactivados');
    return monitor;
  }
  const serverChecks = xmlApiConfigured();
  await monitor.start({ sampler: metricsSampler, serverChecks });
  console.log(
    `[alerts] Avisos por ${monitor.channels.map((c) => CHANNEL_LABEL[c.name] ?? c.name).join(' y ')}` +
      (serverChecks ? '' : ' (solo certificados: sin PLESK_USER/PLESK_PASSWORD no hay datos del servidor)'),
  );
  return monitor;
}

alertsRouter.get('/', (_, res) => {
  res.json(monitor.status());
});

/**
 * Mensaje de prueba. Exige una cabecera propia: un formulario de otra web no puede enviarla, así que
 * la autenticación Basic que el navegador adjunta sola no basta para dispararlo desde fuera (CSRF).
 */
alertsRouter.post('/test', async (req, res) => {
  if (req.get('X-EDF-Request') !== '1') {
    return res.status(403).json({ error: 'Forbidden', message: 'Falta la cabecera X-EDF-Request' });
  }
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
