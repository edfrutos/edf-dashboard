import { Router } from 'express';
import { getServerInfo } from '../services/plesk.js';

export const serverRouter = Router();

function mapPleskServerToDashboard(pleskData) {
  const server = pleskData?.objects?.[0] ?? (Array.isArray(pleskData) ? pleskData[0] : pleskData);
  if (!server) {
    return {
      cpuUsage: 0,
      ramUsage: 0,
      ramTotal: 16,
      diskUsage: 0,
      diskTotal: 100,
      uptime: 'N/A',
      hostname: 'Unknown',
      os: 'Unknown',
      pleskVersion: 'Unknown',
    };
  }

  return {
    cpuUsage: 0,
    ramUsage: 0,
    ramTotal: 16,
    diskUsage: 0,
    diskTotal: 100,
    uptime: 'N/A',
    hostname: server.hostname || server.name || 'Unknown',
    os: server.platform || server.os_version || 'Unix',
    pleskVersion: server.panel_version || 'Unknown',
  };
}

serverRouter.get('/', async (req, res) => {
  try {
    const pleskData = await getServerInfo();
    const stats = mapPleskServerToDashboard(pleskData);
    res.json(stats);
  } catch (error) {
    console.error('[server] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch server info',
      message: error.message,
    });
  }
});
