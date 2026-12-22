import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { appRouter } from './routes/app.js';
import { startMetricsSampler, startWordPressScanner } from './routes/server.js';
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
const PORT = process.env.PORT || 3001;

const { host: HOST, tls: TLS } = resolveListenConfig();

// CORS solo para los orígenes permitidos (antes: cualquier web podía leer la API)
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:4080,http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(basicAuth());
app.use(express.json());

app.use('/api', appRouter);

const server = listen(app, { port: PORT, host: HOST, tls: TLS }, (scheme) => {
  console.log(`[edf-dashboard] API proxy running at ${scheme}://localhost:${PORT} (listening on ${HOST})`);
});

// Histórico de CPU, RAM y disco (Plesk no lo guarda)
startMetricsSampler()
  .then(() => startWordPressScanner())
  .then(() => startExtraServers())
  .catch((err) => console.error('[servers] No se pudieron arrancar los servidores añadidos:', err.message));

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[edf-dashboard] Port ${PORT} is already in use. Stop the other process or change PORT.`);
  } else {
    console.error('[edf-dashboard] Server error:', err);
  }
  process.exit(1);
});
