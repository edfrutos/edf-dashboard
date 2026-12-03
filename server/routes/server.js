import { Router } from 'express';
import { getServerInfo } from '../services/plesk.js';
import { getServerStatistics } from '../services/pleskXml.js';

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

serverRouter.get('/', async (req, res) => {
  try {
    const [pleskData, xmlStats] = await Promise.all([
      getServerInfo(),
      getServerStatistics(),
    ]);
    const stats = mapPleskServerToDashboard(pleskData, xmlStats);
    res.json(stats);
  } catch (error) {
    console.error('[server] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch server info',
      message: error.message,
    });
  }
});
