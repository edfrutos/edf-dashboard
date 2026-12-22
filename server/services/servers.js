/**
 * Servidores Plesk que gestiona el panel: el del .env (principal, no se edita desde la web) y los
 * que se añaden en Configuración, guardados en data/servers.json con permisos 600.
 *
 * Las credenciales solo viajan del navegador al backend: toPublic() es lo único que sale por la API.
 */
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export const DATA_DIR = path.resolve(import.meta.dirname, '../../data');
export const DEFAULT_SERVERS_FILE = path.join(DATA_DIR, 'servers.json');
export const PRIMARY_ID = 'principal';
export const MAX_SERVERS = 20;

/** Dato del formulario que no vale (se responde 400 con el mensaje) */
export class ServerInputError extends Error {}

const splitList = (value) =>
  String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Direcciones que solo valen dentro de la propia máquina */
export const isLoopback = (hostname) => hostname === 'localhost' || hostname === '[::1]' || /^127\./.test(hostname);

/**
 * Dirección de Plesk para los enlaces que abre el navegador. No siempre es la que usa el backend: con el
 * panel en el propio servidor, PLESK_URL suele ser localhost y hace falta PLESK_PUBLIC_URL.
 * null = no se conoce (mejor sin enlace que con uno que lleva al ordenador de quien mira).
 */
export function browserUrl(server) {
  for (const value of [server.publicUrl, server.url]) {
    if (!value) continue;
    try {
      const u = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      if (!isLoopback(u.hostname)) return u.origin;
    } catch {
      /* mal escrita: como si no estuviera */
    }
  }
  return null;
}

/** El servidor del .env. Se lee en cada llamada: sin PLESK_URL existe igualmente, pero sin configurar. */
export function primaryServer(env = process.env) {
  const url = (env.PLESK_URL || '').replace(/\/api\/v2.*$/, '').replace(/\/$/, '');
  return {
    id: PRIMARY_ID,
    name: 'Servidor principal',
    primary: true,
    url,
    publicUrl: (env.PLESK_PUBLIC_URL || '').trim(),
    apiKey: env.PLESK_API_KEY || '',
    user: env.PLESK_USER || '',
    password: env.PLESK_PASSWORD || '',
    insecureTls: ['1', 'true'].includes(env.PLESK_INSECURE_SKIP_TLS),
    expectedStopped: splitList(env.PLESK_SERVICES_EXPECTED_STOPPED),
    expectedInactive: splitList(env.PLESK_DOMAINS_EXPECTED_INACTIVE),
    cpuFormat: (env.PLESK_CPU_FORMAT || 'percent').trim().toLowerCase(),
    cpuCores: parseInt(env.PLESK_CPU_CORES, 10) || 4,
  };
}

/** La XML API da las métricas y los servicios; sin usuario y contraseña solo hay dominios */
export const hasXmlApi = (server) => !!(server.url && server.user && server.password);

/** Lo que puede ver el navegador: nunca la API key ni la contraseña */
export const toPublic = (s) => ({
  id: s.id,
  name: s.name,
  url: s.url,
  primary: !!s.primary,
  user: s.user,
  hasXmlApi: hasXmlApi(s),
  insecureTls: s.insecureTls,
  expectedStopped: s.expectedStopped,
  expectedInactive: s.expectedInactive,
});

function text(value, label, { max = 200, required = false } = {}) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new ServerInputError(`${label}: valor no válido`);
  const v = (value ?? '').trim();
  if (required && !v) throw new ServerInputError(`${label}: es obligatorio`);
  if (v.length > max) throw new ServerInputError(`${label}: demasiado largo`);
  // Van en cabeceras HTTP: un salto de línea rompería la petición
  if ([...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) throw new ServerInputError(`${label}: contiene caracteres no válidos`);
  return v;
}

function parseUrl(value) {
  const raw = text(value, 'Dirección', { required: true, max: 300 });
  let u;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new ServerInputError('Dirección: no es una URL válida (p. ej. https://servidor.ejemplo.es:8443)');
  }
  if (u.protocol !== 'https:') throw new ServerInputError('Dirección: tiene que empezar por https:// (las credenciales no pueden viajar sin cifrar)');
  if (u.username || u.password) throw new ServerInputError('Dirección: no incluyas el usuario ni la contraseña en la URL');
  return u.origin;
}

function list(value, label) {
  if (value === undefined || value === null) return [];
  const items = Array.isArray(value) ? value : splitList(text(value, label, { max: 2000 }));
  if (items.length > 100) throw new ServerInputError(`${label}: demasiados elementos`);
  return items.map((v) => text(v, label)).filter(Boolean);
}

/**
 * Valida lo que llega del formulario. Al editar, una clave o contraseña vacía conserva la guardada,
 * salvo que cambie el destino: si no, bastaría con editar la dirección para mandarlas a otro sitio.
 */
export function buildServer(input, current = null) {
  if (!input || typeof input !== 'object') throw new ServerInputError('Faltan los datos del servidor');
  const url = parseUrl(input.url);
  const user = text(input.user, 'Usuario');
  let apiKey = text(input.apiKey, 'API key', { max: 500 });
  // La contraseña se usa tal cual: puede empezar o acabar en espacio
  text(input.password, 'Contraseña', { max: 500 });
  let password = input.password ?? '';

  const sameTarget = current?.url === url;
  if (!apiKey && sameTarget) apiKey = current.apiKey;
  if (!apiKey) throw new ServerInputError(current ? 'API key: vuelve a escribirla al cambiar la dirección' : 'API key: es obligatoria');
  if (user && !password && sameTarget && current.user === user) password = current.password;
  if (user && !password) throw new ServerInputError('Contraseña: es obligatoria si indicas un usuario');
  if (!user && password) throw new ServerInputError('Usuario: es obligatorio si indicas una contraseña');

  return {
    id: current?.id ?? `s${crypto.randomBytes(6).toString('hex')}`,
    name: text(input.name, 'Nombre', { required: true, max: 60 }),
    url,
    apiKey,
    user,
    password,
    insecureTls: input.insecureTls === true,
    expectedStopped: list(input.expectedStopped, 'Servicios detenidos a propósito'),
    expectedInactive: list(input.expectedInactive, 'Dominios inactivos a propósito'),
  };
}

const isStored = (s) =>
  /^s[0-9a-f]{12}$/.test(s?.id) && ['name', 'url', 'apiKey', 'user', 'password'].every((k) => typeof s[k] === 'string') && s.url.startsWith('https://');

export class ServerRegistry {
  constructor({ file = null } = {}) {
    this.file = file;
    this.extra = [];
    this.broken = false;
  }

  /** Todos, con el principal delante. Sin PLESK_URL el principal solo aparece si no hay otro. */
  list() {
    const primary = primaryServer();
    return primary.url || this.extra.length === 0 ? [primary, ...this.extra] : [...this.extra];
  }

  get(id) {
    return id === PRIMARY_ID ? primaryServer() : (this.extra.find((s) => s.id === id) ?? null);
  }

  checkDuplicate(server) {
    const other = this.list().find((s) => s.url === server.url && s.id !== server.id);
    if (other) throw new ServerInputError(`Ese servidor ya está añadido como «${other.name}»`);
  }

  async put(server) {
    this.checkDuplicate(server);
    const exists = this.extra.some((s) => s.id === server.id);
    if (!exists && this.extra.length >= MAX_SERVERS) throw new ServerInputError(`No se pueden añadir más de ${MAX_SERVERS} servidores`);
    await this.commit(exists ? this.extra.map((s) => (s.id === server.id ? server : s)) : [...this.extra, server]);
  }

  async remove(id) {
    await this.commit(this.extra.filter((s) => s.id !== id));
  }

  /** Primero el disco y luego la memoria: si no se puede guardar, no se da por hecho */
  async commit(next) {
    if (this.broken) throw new Error('No se pudo leer data/servers.json: revísalo antes de cambiar los servidores');
    if (this.file) {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      // Un temporal de un intento anterior conservaría sus permisos
      await fs.rm(tmp, { force: true });
      await fs.writeFile(tmp, JSON.stringify({ version: 1, servers: next }, null, 2), { mode: 0o600 });
      await fs.rename(tmp, this.file);
    }
    this.extra = next;
  }

  async load(file = this.file) {
    this.file = file;
    this.broken = false;
    if (!file) return;
    try {
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!Array.isArray(data?.servers) || !data.servers.every(isStored)) throw new Error('formato no reconocido');
      this.extra = data.servers.map((s) => ({
        ...s,
        insecureTls: s.insecureTls === true,
        expectedStopped: Array.isArray(s.expectedStopped) ? s.expectedStopped.map(String) : [],
        expectedInactive: Array.isArray(s.expectedInactive) ? s.expectedInactive.map(String) : [],
      }));
    } catch (err) {
      if (err.code === 'ENOENT') return;
      // Guardar encima borraría las credenciales de los demás: se bloquea hasta que alguien lo mire
      this.broken = true;
      console.error('[servers] No se pudo leer data/servers.json:', err instanceof SyntaxError ? 'JSON no válido' : err.message);
    }
  }
}

/** Solo en memoria hasta que el punto de entrada llama a startExtraServers() */
export const serverRegistry = new ServerRegistry();

/** Middleware: deja en req.plesk el servidor de ?server=<id> (sin parámetro, el principal) */
export function resolveServer(req, res, next) {
  const id = req.query.server ?? PRIMARY_ID;
  const server = typeof id === 'string' ? serverRegistry.get(id) : null;
  if (!server) return res.status(404).json({ error: 'Unknown server', message: 'Ese servidor ya no está en el panel' });
  req.plesk = server;
  next();
}

/**
 * Exige una cabecera propia en lo que cambia algo: el formulario de otra web no puede enviarla, así
 * que la autenticación Basic que el navegador adjunta sola no basta para dispararlo (CSRF).
 */
export function requireOwnHeader(req, res, next) {
  if (req.get('X-EDF-Request') !== '1') {
    return res.status(403).json({ error: 'Forbidden', message: 'Falta la cabecera X-EDF-Request' });
  }
  next();
}
