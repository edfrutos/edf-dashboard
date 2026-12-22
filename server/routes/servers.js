/**
 * /api/servers: servidores Plesk añadidos desde Configuración, y arranque de su muestreo y sus avisos.
 */
import { Router } from 'express';
import fs from 'fs/promises';
import path from 'path';
import { getDomains } from '../services/plesk.js';
import { checkXmlApi } from '../services/pleskXml.js';
import {
  DATA_DIR,
  DEFAULT_SERVERS_FILE,
  PRIMARY_ID,
  ServerInputError,
  buildServer,
  hasXmlApi,
  requireOwnHeader,
  serverRegistry,
  toPublic,
} from '../services/servers.js';
import { startServerAlerts, stopServerAlerts } from './alerts.js';
import { dropRuntime, runtimeFor } from './server.js';

export const serversRouter = Router();

/** null = nada en disco (tests) */
let dataDir = null;
const dataFile = (kind, id) => (dataDir ? path.join(dataDir, `${kind}-${id}.json`) : null);

async function startServer(server) {
  const { sampler, wordpress, plugins } = runtimeFor(server);
  // Los avisos primero, para no perderse la primera comprobación
  await startServerAlerts(server, sampler, dataFile('alerts-state', server.id), wordpress);
  wordpress.file = dataFile('wordpress', server.id);
  plugins.file = dataFile('wordpress-inventory', server.id);
  await plugins.load();
  await wordpress.start();
  if (!hasXmlApi(server)) return;
  sampler.file = dataFile('metrics-history', server.id);
  await sampler.start();
}

async function stopServer(id) {
  await Promise.all([stopServerAlerts(id), dropRuntime(id)]);
}

/** Llamar después de startAlerts(), que es quien decide si hay canales de aviso */
export async function startExtraServers({ dir = DATA_DIR, file = DEFAULT_SERVERS_FILE } = {}) {
  dataDir = dir;
  await serverRegistry.load(file);
  for (const server of serverRegistry.extra) await startServer(server);
  if (serverRegistry.extra.length) console.log(`[servers] ${serverRegistry.extra.length} servidores añadidos desde Configuración`);
}

/** Los cambios van de uno en uno: dos a la vez se pisarían al guardar */
let queue = Promise.resolve();
function serial(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

/** Prueba las dos API. Devuelve el motivo del fallo, o null si todo va bien. */
async function connectionProblem(server) {
  try {
    await getDomains(server);
  } catch (err) {
    if (err.status === 401 || err.status === 403) return 'Plesk rechaza la API key (revisa la clave y las IP que tiene permitidas).';
    return `No se pudo usar la API REST: ${String(err.message).slice(0, 300)}`;
  }
  if (!hasXmlApi(server)) return null;
  try {
    await checkXmlApi(server);
    return null;
  } catch (err) {
    return `La API key funciona, pero la XML API no acepta el usuario y la contraseña: ${String(err.message).slice(0, 300)}`;
  }
}

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ServerInputError) return res.status(400).json({ error: 'Invalid server', message: err.message });
    console.error('[servers] Error:', err.message);
    res.status(500).json({ error: 'Failed to save server', message: err.message });
  }
};

serversRouter.get('/', (_, res) => {
  res.json({ servers: serverRegistry.list().map(toPublic) });
});

async function save(req, res, current) {
  const server = buildServer(req.body, current);
  serverRegistry.checkDuplicate(server);
  // Guardar una clave mala haría preguntar a Plesk cada 5 min con ella, y su cortafuegos bloquearía la IP
  if (req.body.force !== true) {
    const problem = await connectionProblem(server);
    if (problem) return res.status(422).json({ error: 'Connection failed', message: problem });
  }
  await serverRegistry.put(server);
  await stopServer(server.id);
  await startServer(server);
  res.status(current ? 200 : 201).json({ server: toPublic(server) });
}

function editable(req, res) {
  if (req.params.id === PRIMARY_ID) {
    res.status(409).json({ error: 'Primary server', message: 'El servidor principal se configura en el .env' });
    return null;
  }
  const server = serverRegistry.get(req.params.id);
  if (!server) res.status(404).json({ error: 'Unknown server', message: 'Ese servidor ya no está en el panel' });
  return server;
}

serversRouter.post('/', requireOwnHeader, handle((req, res) => serial(() => save(req, res, null))));

serversRouter.put('/:id', requireOwnHeader, handle((req, res) =>
  serial(async () => {
    const current = editable(req, res);
    if (current) await save(req, res, current);
  }),
));

serversRouter.delete('/:id', requireOwnHeader, handle((req, res) =>
  serial(async () => {
    const current = editable(req, res);
    if (!current) return;
    await serverRegistry.remove(current.id);
    await stopServer(current.id);
    for (const kind of ['metrics-history', 'alerts-state']) {
      const file = dataFile(kind, current.id);
      if (file) await fs.rm(file, { force: true });
    }
    res.json({ ok: true });
  }),
));
