/**
 * Servidor unificado: Express (API) + Vite (frontend) en el mismo puerto.
 * Sin proxy ni CORS: frontend y API comparten origen.
 */
import 'dotenv/config';
import express from 'express';
import ViteExpress from 'vite-express';
import { appRouter } from './routes/app.js';
import { startMetricsSampler, startWordPressScanner } from './routes/server.js';
import { startAlerts } from './routes/alerts.js';
import { startExtraServers } from './routes/servers.js';
import { basicAuth, listen, resolveListenConfig } from './security.js';

process.on('uncaughtException', (err) => {
  console.error('[edf-dashboard] Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[edf-dashboard] Unhandled rejection:', reason);
});

const app = express();
const PORT = process.env.PORT || 4080;
const { host: HOST, tls: TLS } = resolveListenConfig();

// Autenticación antes de cualquier ruta (API y frontend servido por Vite)
app.use(basicAuth());
app.use(express.json());

// API (antes de Vite para que tenga prioridad)
app.use('/api', appRouter);

// Por defecto solo local; fuera de loopback exige credenciales y TLS (ver security.js)
const server = listen(app, { port: PORT, host: HOST, tls: TLS }, (scheme) => {
  console.log(`[edf-dashboard] Servidor en ${scheme}://localhost:${PORT} (escuchando en ${HOST})`);
});

ViteExpress.bind(app, server);

// Avisos por correo y Telegram (antes del muestreo, para escuchar su primera comprobación) e
// histórico de CPU, RAM y disco (Plesk no lo guarda)
startAlerts()
  .catch((err) => console.error('[alerts] No se pudieron arrancar los avisos:', err.message))
  .finally(() => startMetricsSampler())
  .then(() => startWordPressScanner())
  .then(() => startExtraServers())
  .catch((err) => console.error('[servers] No se pudieron arrancar los servidores añadidos:', err.message));

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[edf-dashboard] Puerto ${PORT} en uso. Detén el otro proceso o cambia PORT.`);
  } else {
    console.error('[edf-dashboard] Error:', err);
  }
  process.exit(1);
});
