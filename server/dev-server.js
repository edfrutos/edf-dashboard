/**
 * Servidor unificado: Express (API) + Vite (frontend) en el mismo puerto.
 * Sin proxy ni CORS: frontend y API comparten origen.
 */
import 'dotenv/config';
import express from 'express';
import ViteExpress from 'vite-express';
import { domainsRouter } from './routes/domains.js';
import { serverRouter } from './routes/server.js';

process.on('uncaughtException', (err) => {
  console.error('[edf-dashboard] Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[edf-dashboard] Unhandled rejection:', reason);
});

const app = express();
const PORT = process.env.PORT || 3002;

app.use(express.json());

// API routes (antes de Vite para que tengan prioridad)
app.use('/api/domains', domainsRouter);
app.use('/api/server', serverRouter);
app.get('/api/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/user', async (_, res) => {
  try {
    const { getAdminUser } = await import('./services/plesk.js');
    const user = await getAdminUser();
    res.json(user);
  } catch (err) {
    const pleskUser = process.env.PLESK_USER || 'admin';
    res.json({
      login: pleskUser,
      name: pleskUser,
      email: null,
      type: 'admin',
      company: null,
    });
  }
});

app.get('/api/clients', async (_, res) => {
  try {
    const { getClients } = await import('./services/plesk.js');
    const clients = await getClients();
    res.json(clients);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/config', (_, res) => {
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

app.get('/api/plesk-test', async (_, res) => {
  try {
    const { getDomains } = await import('./services/plesk.js');
    const domains = await getDomains();
    res.json({ ok: true, domainsCount: domains?.length ?? 0 });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Escuchar en todas las interfaces para acceso por red
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[edf-dashboard] Servidor en http://localhost:${PORT}`);
  console.log(`[edf-dashboard] Red: http://<tu-ip>:${PORT}`);
});

ViteExpress.bind(app, server);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[edf-dashboard] Puerto ${PORT} en uso. Detén el otro proceso o cambia PORT.`);
  } else {
    console.error('[edf-dashboard] Error:', err);
  }
  process.exit(1);
});
