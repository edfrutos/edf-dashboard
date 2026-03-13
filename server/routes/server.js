import { Router } from 'express';
import { getServerInfo } from '../services/plesk.js';
import { getServerStatistics } from '../services/pleskXml.js';

export const serverRouter = Router();

const DEFAULT_STATS = {
  cpuUsage: 0,
  ramUsage: 0,
  ramTotal: 16,
  diskUsage: 0,
  diskTotal: 100,
  uptime: 'N/D',
};

function mapPleskServerToDashboard(pleskData, xmlStats = null) {
  const server = pleskData?.objects?.[0] ?? (Array.isArray(pleskData) ? pleskData[0] : pleskData);
  if (!server) {
    return { ...DEFAULT_STATS, hostname: 'Unknown', os: 'Unknown', pleskVersion: 'Unknown' };
  }

  const rawCpu = xmlStats?.cpuUsage ?? DEFAULT_STATS.cpuUsage;
  const cpuUsage = typeof rawCpu === 'number' ? Math.min(100, Math.max(0, rawCpu)) : DEFAULT_STATS.cpuUsage;
  const cpuUsageNote = xmlStats?.cpuUsageNote || 'exact';

  return {
    cpuUsage,
    cpuUsageNote,
    ramUsage: xmlStats?.ramUsage ?? DEFAULT_STATS.ramUsage,
    ramTotal: xmlStats?.ramTotal ?? DEFAULT_STATS.ramTotal,
    diskUsage: xmlStats?.diskUsage ?? DEFAULT_STATS.diskUsage,
    diskTotal: xmlStats?.diskTotal ?? DEFAULT_STATS.diskTotal,
    uptime: xmlStats?.uptime || DEFAULT_STATS.uptime,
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
