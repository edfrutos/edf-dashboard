import 'dotenv/config';
import express from 'express';
import cors from 'cors';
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
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

app.use('/api/domains', domainsRouter);
app.use('/api/server', serverRouter);

app.get('/api/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

const server = app.listen(PORT, () => {
  console.log(`[edf-dashboard] API proxy running at http://localhost:${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[edf-dashboard] Port ${PORT} is already in use. Stop the other process or change PORT.`);
  } else {
    console.error('[edf-dashboard] Server error:', err);
  }
  process.exit(1);
});
