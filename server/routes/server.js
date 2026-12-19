import { Router } from 'express';
import { getServerInfo } from '../services/plesk.js';
import { getActionLog, getServerStatistics } from '../services/pleskXml.js';
import { DEFAULT_LINES, MAX_LINES, getLogSources, tailFile } from '../services/logFiles.js';
import { DEFAULT_HISTORY_FILE, HISTORY_RANGES, MetricsSampler } from '../services/metricsHistory.js';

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

async function fetchStats() {
  const [pleskData, xmlStats] = await Promise.all([getServerInfo(), getServerStatistics()]);
  return mapPleskServerToDashboard(pleskData, xmlStats);
}

/** Solo en memoria hasta que el punto de entrada llama a startMetricsSampler() */
export const metricsSampler = new MetricsSampler({ fetchStats });

export const xmlApiConfigured = () => !!(process.env.PLESK_URL && process.env.PLESK_USER && process.env.PLESK_PASSWORD);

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

/** Una consulta de menos de 1 min se reutiliza (varios navegadores, o el navegador justo tras el muestreo) */
const STATS_MAX_AGE_MS = 60 * 1000;

serverRouter.get('/', async (req, res) => {
  try {
    res.json(await metricsSampler.getStats({ maxAgeMs: STATS_MAX_AGE_MS }));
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
  res.json({
    range,
    intervalMs: metricsSampler.intervalMs,
    sampling: metricsSampler.timer !== null,
    samples: metricsSampler.history(range),
  });
});

export const ACTIVITY_DEFAULT_LIMIT = 50;
export const ACTIVITY_MAX_LIMIT = 200;
/** Como /api/server: varios navegadores abiertos no multiplican las consultas a Plesk */
const ACTIVITY_MAX_AGE_MS = 60 * 1000;

/** Última consulta del Registro de acciones (se pide siempre el máximo y se recorta al responder) */
const activityCache = { at: 0, events: null, pending: null };

export function resetActivityCache() {
  activityCache.at = 0;
  activityCache.events = null;
  activityCache.pending = null;
}

async function recentActivity() {
  if (activityCache.events && Date.now() - activityCache.at < ACTIVITY_MAX_AGE_MS) return activityCache.events;
  if (!activityCache.pending) {
    activityCache.pending = getActionLog(ACTIVITY_MAX_LIMIT)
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
  if (!xmlApiConfigured()) return res.json({ available: false, events: [] });
  try {
    const events = await recentActivity();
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
  res.json({ sources: getLogSources() });
});

serverRouter.get('/logs/:id', async (req, res) => {
  const lines = req.query.lines === undefined ? DEFAULT_LINES : Number(req.query.lines);
  if (!Number.isInteger(lines) || lines < 1 || lines > MAX_LINES) {
    return res.status(400).json({ error: `lines debe ser un entero entre 1 y ${MAX_LINES}` });
  }
  const source = getLogSources().find((s) => s.id === req.params.id);
  if (!source) return res.status(404).json({ error: 'Fuente de log desconocida' });
  const result = await tailFile(source.path, lines);
  if (!result.available) console.warn(`[logs] ${source.path}: ${result.message}`);
  res.json({ ...source, ...result });
});
