/**
 * Rutas comunes a los dos puntos de entrada (dev-server.js e index.js).
 * Montar con app.use('/api', appRouter) para que ambos expongan la misma API.
 */
import { Router } from 'express';
import { domainsRouter } from './domains.js';
import { serverRouter } from './server.js';
import { alertsRouter } from './alerts.js';
import { getAdminUser, getClients, getDomains } from '../services/plesk.js';

export const appRouter = Router();

appRouter.use('/domains', domainsRouter);
appRouter.use('/server', serverRouter);
appRouter.use('/alerts', alertsRouter);

appRouter.get('/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// getAdminUser() ya devuelve un perfil de respaldo si Plesk falla
appRouter.get('/user', async (_, res) => {
  res.json(await getAdminUser());
});

appRouter.get('/clients', async (_, res) => {
  try {
    res.json(await getClients());
  } catch (err) {
    console.error('[clients] Error:', err.message);
    res.status(502).json({ error: 'Failed to fetch clients', message: err.message });
  }
});

appRouter.get('/config', (_, res) => {
  const pleskUrl = process.env.PLESK_URL?.replace(/\/$/, '') || '';
  const pleskPanelBase = pleskUrl ? pleskUrl.replace(/\/api\/v2.*$/, '') : null;
  let sshHost = null;
  if (pleskUrl) {
    try {
      const u = new URL(pleskUrl.startsWith('http') ? pleskUrl : `https://${pleskUrl}`);
      sshHost = u.hostname;
    } catch {
      sshHost = pleskUrl.replace(/^https?:\/\//, '').split(':')[0].split('/')[0];
    }
  }
  res.json({ pleskPanelBase, sshHost });
});

appRouter.get('/plesk-test', async (_, res) => {
  try {
    const domains = await getDomains();
    res.json({ ok: true, domainsCount: domains?.length ?? 0 });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});
