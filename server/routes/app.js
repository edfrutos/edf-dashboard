/**
 * Rutas comunes a los dos puntos de entrada (dev-server.js e index.js).
 * Montar con app.use('/api', appRouter) para que ambos expongan la misma API.
 */
import { Router } from 'express';
import { domainsRouter } from './domains.js';
import { serverRouter } from './server.js';
import { alertsRouter } from './alerts.js';
import { serversRouter } from './servers.js';
import { getAdminUser, getClients, getDomains } from '../services/plesk.js';
import { resolveServer } from '../services/servers.js';

export const appRouter = Router();

appRouter.use('/servers', serversRouter);
// Lo que depende del servidor elegido: ?server=<id>, o el principal si no se indica
appRouter.use('/domains', resolveServer, domainsRouter);
appRouter.use('/server', resolveServer, serverRouter);
appRouter.use('/alerts', alertsRouter);

appRouter.get('/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// getAdminUser() ya devuelve un perfil de respaldo si Plesk falla
appRouter.get('/user', resolveServer, async (req, res) => {
  res.json(await getAdminUser(req.plesk));
});

appRouter.get('/clients', resolveServer, async (req, res) => {
  try {
    res.json(await getClients(req.plesk));
  } catch (err) {
    console.error('[clients] Error:', err.message);
    res.status(502).json({ error: 'Failed to fetch clients', message: err.message });
  }
});

appRouter.get('/config', resolveServer, (req, res) => {
  const { url } = req.plesk;
  let sshHost = null;
  if (url) {
    try {
      sshHost = new URL(url.startsWith('http') ? url : `https://${url}`).hostname;
    } catch {
      sshHost = url.replace(/^https?:\/\//, '').split(':')[0].split('/')[0];
    }
  }
  res.json({ pleskPanelBase: url || null, sshHost });
});

appRouter.get('/plesk-test', resolveServer, async (req, res) => {
  try {
    const domains = await getDomains(req.plesk);
    res.json({ ok: true, domainsCount: domains?.length ?? 0 });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});
