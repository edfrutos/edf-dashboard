import { Router, json } from 'express';
import { getServerInfo } from '../services/plesk.js';
import { getActionLog, getServerStatistics } from '../services/pleskXml.js';
import { PRIMARY_ID, hasXmlApi, isLoopback, primaryServer, requireOwnHeader, serverRegistry } from '../services/servers.js';
import { DEFAULT_LINES, MAX_LINES, getLogSources, tailFile } from '../services/logFiles.js';
import { DEFAULT_HISTORY_FILE, HISTORY_RANGES, MetricsSampler } from '../services/metricsHistory.js';
import { DEFAULT_WORDPRESS_FILE, VulnFeed, WordPressScanner, fetchInventory } from '../services/wordpress.js';
import { PluginError, PluginManager } from '../services/wpPlugins.js';
import { notifyAction } from './alerts.js';

export const serverRouter = Router();

/** Sin datos de la XML API las métricas van a null (la UI muestra N/D), nunca valores inventados. */
const EMPTY_METRICS = {
  cpuUsage: null,
  cpuUsageNote: null,
  ramUsage: null,
  ramTotal: null,
  diskUsage: null,
  diskTotal: null,
  uptime: null,
  services: null,
  metricsAvailable: false,
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Un total de 0 significa que Plesk no lo informó */
const total = (v) => (num(v) !== null && v > 0 ? v : null);

function mapMetrics(xmlStats) {
  if (!xmlStats) return EMPTY_METRICS;
  const cpu = num(xmlStats.cpuUsage);
  const ramTotal = total(xmlStats.ramTotal);
  const diskTotal = total(xmlStats.diskTotal);
  return {
    cpuUsage: cpu === null ? null : Math.min(100, Math.max(0, cpu)),
    cpuUsageNote: cpu === null ? null : xmlStats.cpuUsageNote || 'exact',
    ramUsage: ramTotal === null ? null : num(xmlStats.ramUsage),
    ramTotal,
    diskUsage: diskTotal === null ? null : num(xmlStats.diskUsage),
    diskTotal,
    uptime: xmlStats.uptime || null,
    services: Array.isArray(xmlStats.services) ? xmlStats.services : null,
    metricsAvailable: true,
  };
}

function mapPleskServerToDashboard(pleskData, xmlStats = null) {
  const server = pleskData?.objects?.[0] ?? (Array.isArray(pleskData) ? pleskData[0] : pleskData);
  const metrics = mapMetrics(xmlStats);
  if (!server) {
    return { ...metrics, hostname: 'Unknown', os: 'Unknown', pleskVersion: 'Unknown' };
  }

  return {
    ...metrics,
    hostname: server.hostname || server.name || 'Unknown',
    os: server.platform || server.os_version || 'Unix',
    pleskVersion: server.panel_version || 'Unknown',
  };
}

async function fetchStats(server) {
  const [pleskData, xmlStats] = await Promise.all([getServerInfo(server), getServerStatistics(server)]);
  return mapPleskServerToDashboard(pleskData, xmlStats);
}

/** Del servidor principal. Solo en memoria hasta que el punto de entrada llama a startMetricsSampler() */
export const metricsSampler = new MetricsSampler({ fetchStats: () => fetchStats(primaryServer()) });

export const xmlApiConfigured = () => hasXmlApi(primaryServer());

const emptyActivity = () => ({ at: 0, events: null, pending: null });

/** Base de vulnerabilidades de Wordfence, compartida por todos los servidores (se descarga una vez) */
export const wordpressFeed = new VulnFeed();

const extraServer = (id) => {
  const server = serverRegistry.get(id);
  if (!server) throw new Error('El servidor ya no está en el panel');
  return server;
};

const STATE_ICON = { ok: '✅', warning: '⚠️', error: '❌' };

/**
 * Escáner de vulnerabilidades y gestor de plugins de un servidor. Comparten la lista de plugins: la revisión
 * la deja en el gestor (para buscar sin esperar) y una actualización pide una revisión nueva al terminar.
 */
function wordpressFor(id, getServer, local) {
  const plugins = new PluginManager({ getServer, local, fetchAll: () => fetchInventory(getServer()) });
  const wordpress = new WordPressScanner({
    fetchInventory: async () => {
      const sites = await fetchInventory(getServer());
      plugins.setInventory(sites);
      return sites;
    },
    feed: wordpressFeed,
  });
  plugins.onJobDone = async (job) => {
    const done = job.sites.filter((s) => s.state !== 'error').length;
    const what = job.type === 'theme' ? 'Tema' : 'Plugin';
    await notifyAction(id, `${what} ${job.slug} actualizado desde el panel en ${done} de ${job.sites.length} webs`, [
      `ZIP: ${job.zipName}`,
      ...job.sites.map((s) => `${STATE_ICON[s.state] ?? '•'} ${s.host}: ${s.before ?? '?'} → ${s.after ?? '?'}${s.statusAfter ? ` (${s.statusAfter})` : ''}${s.message ? ` — ${s.message}` : ''}`),
    ]);
    if (wordpress.configured) await wordpress.scan();
  };
  return { wordpress, plugins };
}

/** ¿Está el Plesk principal en este mismo equipo? Solo entonces WP-CLI ve el /tmp del panel */
function primaryIsLocal() {
  try {
    return isLoopback(new URL(primaryServer().url).hostname);
  } catch {
    return false;
  }
}

const primaryWordPress = wordpressFor(PRIMARY_ID, () => primaryServer(), primaryIsLocal);

/** Del servidor principal. Solo en memoria hasta que el punto de entrada llama a startWordPressScanner() */
export const wordpressScanner = primaryWordPress.wordpress;

/**
 * Lo que se recuerda de cada servidor: su muestreador, la última consulta del Registro de acciones, el
 * escáner de vulnerabilidades de sus WordPress y el gestor de sus plugins
 */
const runtimes = new Map([[PRIMARY_ID, { sampler: metricsSampler, activity: emptyActivity(), ...primaryWordPress }]]);

export function runtimeFor({ id }) {
  if (!runtimes.has(id)) {
    const sampler = new MetricsSampler({ fetchStats: async () => fetchStats(extraServer(id)) });
    // Un ZIP solo se puede subir al servidor donde está el panel: los añadidos son siempre remotos
    runtimes.set(id, { sampler, activity: emptyActivity(), ...wordpressFor(id, () => extraServer(id), false) });
  }
  return runtimes.get(id);
}

/** Al quitar un servidor o cambiar sus datos: detiene el muestreo y olvida lo que hubiera en memoria */
export async function dropRuntime(id) {
  const runtime = runtimes.get(id);
  if (!runtime || id === PRIMARY_ID) return;
  runtimes.delete(id);
  const { sampler, wordpress, plugins } = runtime;
  sampler.stop();
  wordpress.stop();
  wordpress.file = null;
  plugins.file = null;
  const { inflight } = sampler;
  // Una consulta a medias no debe escribir después de que se borre o se recargue el fichero
  sampler.file = null;
  await Promise.all([sampler.writing, wordpress.writing, plugins.writing]);
  inflight?.catch(() => {});
}

/** Lanza el muestreo periódico si la XML API está configurada (sin ella no hay métricas que guardar) */
export async function startMetricsSampler(file = DEFAULT_HISTORY_FILE) {
  if (!xmlApiConfigured()) {
    console.log('[metrics] Sin PLESK_USER/PLESK_PASSWORD: no se guarda histórico de métricas');
    return;
  }
  metricsSampler.file = file;
  await metricsSampler.start();
  console.log(`[metrics] Histórico de métricas en ${file}`);
}

/** Comprueba cada 12 h los WordPress del servidor principal, si hay WORDFENCE_API_KEY */
export async function startWordPressScanner(file = DEFAULT_WORDPRESS_FILE) {
  wordpressScanner.file = file;
  // La lista de plugins, al lado: data/wordpress-inventory.json
  primaryWordPress.plugins.file = file.replace(/\.json$/, '-inventory.json');
  await primaryWordPress.plugins.load();
  await primaryWordPress.plugins.purgeUploads();
  if (await wordpressScanner.start()) console.log('[wordpress] Vulnerabilidades de WordPress: se comprueban cada 12 h');
  else console.log('[wordpress] Sin WORDFENCE_API_KEY: no se comprueban las vulnerabilidades de WordPress');
}

/** Una consulta de menos de 1 min se reutiliza (varios navegadores, o el navegador justo tras el muestreo) */
const STATS_MAX_AGE_MS = 60 * 1000;

serverRouter.get('/', async (req, res) => {
  try {
    res.json(await runtimeFor(req.plesk).sampler.getStats({ maxAgeMs: STATS_MAX_AGE_MS }));
  } catch (error) {
    console.error('[server] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch server info',
      message: error.message,
    });
  }
});

serverRouter.get('/history', (req, res) => {
  const range = req.query.range ?? '24h';
  if (!HISTORY_RANGES.includes(range)) {
    return res.status(400).json({ error: `range debe ser uno de: ${HISTORY_RANGES.join(', ')}` });
  }
  const { sampler } = runtimeFor(req.plesk);
  res.json({
    range,
    intervalMs: sampler.intervalMs,
    sampling: sampler.timer !== null,
    samples: sampler.history(range),
  });
});

export const ACTIVITY_DEFAULT_LIMIT = 50;
export const ACTIVITY_MAX_LIMIT = 200;
/** Como /api/server: varios navegadores abiertos no multiplican las consultas a Plesk */
const ACTIVITY_MAX_AGE_MS = 60 * 1000;

export function resetActivityCache() {
  for (const runtime of runtimes.values()) runtime.activity = emptyActivity();
}

/** Se pide siempre el máximo y se recorta al responder */
async function recentActivity(server) {
  const activityCache = runtimeFor(server).activity;
  if (activityCache.events && Date.now() - activityCache.at < ACTIVITY_MAX_AGE_MS) return activityCache.events;
  if (!activityCache.pending) {
    activityCache.pending = getActionLog(ACTIVITY_MAX_LIMIT, server)
      .then((events) => {
        // Un fallo (null) no se guarda: la siguiente petición vuelve a intentarlo
        if (events) Object.assign(activityCache, { at: Date.now(), events });
        return events;
      })
      .finally(() => {
        activityCache.pending = null;
      });
  }
  return activityCache.pending;
}

serverRouter.get('/activity', async (req, res) => {
  const limit = req.query.limit === undefined ? ACTIVITY_DEFAULT_LIMIT : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > ACTIVITY_MAX_LIMIT) {
    return res.status(400).json({ error: `limit debe ser un entero entre 1 y ${ACTIVITY_MAX_LIMIT}` });
  }
  if (!hasXmlApi(req.plesk)) return res.json({ available: false, events: [] });
  try {
    const events = await recentActivity(req.plesk);
    if (!events) {
      return res.status(502).json({
        error: 'Failed to fetch action log',
        message: 'Plesk no devolvió el Registro de acciones',
      });
    }
    res.json({ available: true, events: events.slice(0, limit) });
  } catch (error) {
    console.error('[activity] Error:', error.message);
    res.status(502).json({ error: 'Failed to fetch action log', message: error.message });
  }
});

/** Ficheros de log que el administrador permite leer (LOG_FILES); el navegador solo elige por id */
serverRouter.get('/logs', (req, res) => {
  // Se leen del disco de esta máquina: los de otro servidor no están aquí
  if (!req.plesk.primary) return res.json({ sources: [], remote: true });
  res.json({ sources: getLogSources() });
});

serverRouter.get('/logs/:id', async (req, res) => {
  const lines = req.query.lines === undefined ? DEFAULT_LINES : Number(req.query.lines);
  if (!Number.isInteger(lines) || lines < 1 || lines > MAX_LINES) {
    return res.status(400).json({ error: `lines debe ser un entero entre 1 y ${MAX_LINES}` });
  }
  const source = req.plesk.primary && getLogSources().find((s) => s.id === req.params.id);
  if (!source) return res.status(404).json({ error: 'Fuente de log desconocida' });
  const result = await tailFile(source.path, lines);
  if (!result.available) console.warn(`[logs] ${source.path}: ${result.message}`);
  res.json({ ...source, ...result });
});

/** Vulnerabilidades conocidas en los WordPress del servidor (última comprobación) */
serverRouter.get('/wordpress', (req, res) => {
  res.json(runtimeFor(req.plesk).wordpress.status());
});

/** Comprobar ahora. Responde enseguida: el resultado se consulta después con GET /wordpress */
serverRouter.post('/wordpress/scan', requireOwnHeader, (req, res) => {
  const scanner = runtimeFor(req.plesk).wordpress;
  if (!scanner.configured) {
    return res.status(409).json({ error: 'Not configured', message: 'Falta WORDFENCE_API_KEY en el .env del panel' });
  }
  const { started, retryInMs } = scanner.requestScan();
  if (retryInMs) {
    res.set('Retry-After', String(Math.ceil(retryInMs / 1000)));
    return res.status(429).json({ error: 'Too many requests', message: `Espera ${Math.ceil(retryInMs / 1000)} s antes de otra comprobación` });
  }
  res.status(202).json({ started, status: scanner.status() });
});

/* ---------- Plugins: buscar en qué webs está uno y actualizarlo con un ZIP ---------- */

function sendPluginError(res, err) {
  if (err instanceof PluginError) return res.status(err.status).json({ error: 'Plugin', message: err.message });
  console.error('[plugins]', err);
  return res.status(500).json({ error: 'Internal', message: err.message });
}

/** Estado: cuándo se leyó la lista, si se puede subir un ZIP y la última actualización */
serverRouter.get('/wordpress/plugins', async (req, res) => {
  res.json(await runtimeFor(req.plesk).plugins.status());
});

/** ?q=texto → plugins y temas cuyo slug o nombre lo contienen, con las webs donde están */
serverRouter.get('/wordpress/plugins/search', (req, res) => {
  const q = String(req.query.q ?? '').slice(0, 100);
  res.json(runtimeFor(req.plesk).plugins.search(q));
});

/** Vuelve a leer los plugins de todas las webs. Responde enseguida; se sigue con GET /wordpress/plugins */
serverRouter.post('/wordpress/plugins/refresh', requireOwnHeader, (req, res) => {
  const plugins = runtimeFor(req.plesk).plugins;
  plugins.refresh();
  res.status(202).json({ refreshing: true });
});

/**
 * Sube un ZIP (cuerpo en bruto, Content-Type application/zip u octet-stream; nombre en X-File-Name).
 * Se guarda en /tmp hasta que se use o caduque (1 h).
 */
serverRouter.post('/wordpress/plugins/upload', requireOwnHeader, async (req, res) => {
  if (req.is('application/json')) return res.status(415).json({ error: 'Plugin', message: 'Envía el ZIP tal cual, no en JSON' });
  try {
    const name = decodeURIComponent(req.get('X-File-Name') || 'plugin.zip');
    res.status(201).json(await runtimeFor(req.plesk).plugins.receiveUpload(req, name));
  } catch (err) {
    // Si se corta antes de leer todo el cuerpo, que el navegador reciba la respuesta y no se quede esperando
    if (!req.complete) res.set('Connection', 'close');
    sendPluginError(res, err);
  }
});

/** Arranca la actualización: { uploadId, slug, siteIds, activate: 'all'|'keep', confirm: slug } */
serverRouter.post('/wordpress/plugins/update', requireOwnHeader, json({ limit: '10kb' }), (req, res) => {
  try {
    const job = runtimeFor(req.plesk).plugins.startUpdate(req.body ?? {});
    console.log(`[plugins] Actualización de ${job.type === 'theme' ? 'tema' : 'plugin'} ${job.slug} pedida desde ${req.ip} en ${job.sites.length} webs`);
    res.status(202).json(job);
  } catch (err) {
    sendPluginError(res, err);
  }
});
