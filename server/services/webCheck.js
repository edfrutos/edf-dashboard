/**
 * ¿Responden las webs del servidor? Pide la portada de cada una y distingue las que funcionan de las caídas
 * (no contestan) y de las que dan error (5xx, o el «error crítico» de WordPress a medio pintar la página).
 *
 * No son caídas: un 401, 403 o 404 (la web contesta) ni un certificado que no valida (tiene su propio aviso).
 */
import http from 'http';
import https from 'https';

/** Cada cuánto se comprueban. Con dos fallos seguidos (alerts.js), una caída se avisa en unos 10 min */
export const WEB_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 20 * 1000;
const MAX_REDIRECTS = 5;
/** Pocas a la vez: las webs están en el mismo servidor y cada portada puede ejecutar WordPress */
const CONCURRENCY = 4;
const MAX_BODY_BYTES = 5 * 1024 * 1024;

/**
 * Si PHP falla cuando la página ya ha empezado a salir, WordPress responde 200 y corta ahí con este texto.
 * Solo se mira el final: un artículo que hable del error lo tendría en medio.
 */
const TAIL_CHARS = 1500;
const CRITICAL_ERROR = /There has been a critical error on this website|Ha habido un error crítico en esta web/i;

const DNS_ERRORS = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENODATA']);
const ERROR_TEXT = {
  ECONNREFUSED: 'rechaza la conexión',
  ECONNRESET: 'corta la conexión',
  TIMEOUT: `no contesta en ${TIMEOUT_MS / 1000} s`,
  EHOSTUNREACH: 'servidor inaccesible',
  ENETUNREACH: 'servidor inaccesible',
};

function request(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    // Tope de toda la petición, no solo de inactividad
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), timeoutMs);
    const finish = (fn, value) => {
      clearTimeout(timer);
      fn(value);
    };
    const req = client.get(
      url,
      { rejectUnauthorized: false, agent: false, headers: { 'User-Agent': 'EDF-Dashboard (comprobacion de disponibilidad)', Accept: 'text/html,*/*' } },
      (res) => {
        let tail = '';
        let size = 0;
        const done = () => finish(resolve, { code: res.statusCode, location: res.headers.location ?? null, tail });
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          tail = (tail + chunk).slice(-TAIL_CHARS);
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            tail = '';
            done();
            res.destroy();
          }
        });
        res.on('end', done);
        res.on('error', (err) => finish(reject, err));
      },
    );
    req.on('error', (err) => finish(reject, err));
  });
}

const bareHost = (hostname) => hostname.replace(/^www\./, '');

/** Sigue las redirecciones dentro de la misma web (http → https, con o sin www); fuera de ella, la web contesta */
async function finalResponse(start, timeoutMs) {
  let url = new URL(start);
  for (let i = 0; ; i++) {
    const res = await request(url, timeoutMs);
    if (res.code < 300 || res.code >= 400 || !res.location || i >= MAX_REDIRECTS) return res;
    let next;
    try {
      next = new URL(res.location, url);
    } catch {
      return res;
    }
    if (!/^https?:$/.test(next.protocol) || bareHost(next.hostname) !== bareHost(url.hostname)) return res;
    url = next;
  }
}

/**
 * @param {string} url dirección https://…; si no se puede conectar, se prueba también por http
 * @returns {Promise<{ state: 'up'|'error'|'down'|'unknown', code: number|null, detail: string }>}
 *   unknown: el nombre no resuelve (subdominios sin DNS, o el DNS de este equipo): no se sabe si la web funciona
 */
export async function checkWeb(url, { timeoutMs = TIMEOUT_MS } = {}) {
  let res;
  try {
    res = await finalResponse(url, timeoutMs);
  } catch (err) {
    try {
      if (DNS_ERRORS.has(err.code) || err.code === 'TIMEOUT' || !url.startsWith('https:')) throw err;
      res = await finalResponse(url.replace(/^https:/, 'http:'), timeoutMs);
    } catch {
      // Cuenta el primer fallo: es el de la dirección que usan las visitas
      if (DNS_ERRORS.has(err.code)) return { state: 'unknown', code: null, detail: 'el dominio no resuelve' };
      return { state: 'down', code: null, detail: ERROR_TEXT[err.code] ?? `no se puede conectar (${err.code ?? err.message})` };
    }
  }
  if (res.code >= 500) return { state: 'error', code: res.code, detail: `responde con error ${res.code}` };
  if (CRITICAL_ERROR.test(res.tail)) return { state: 'error', code: res.code, detail: 'WordPress muestra «error crítico»' };
  return { state: 'up', code: res.code, detail: '' };
}

const isExcluded = (name, excluded) => excluded.some((e) => name === e || name.endsWith(`.${e}`));

/**
 * Qué webs vigilar: los dominios activos y, además, los WordPress instalados en una carpeta.
 * @param {Array} domains fetchDashboardDomains()
 * @param {Array} [sites] instalaciones de WordPressScanner
 * @param {string[]} [excluded] nombres que no se vigilan, con sus subdominios
 * @returns {Array<{ name: string, url: string }>}
 */
export function webTargets(domains, sites = [], excluded = []) {
  const targets = new Map();
  const active = new Set();
  for (const d of domains ?? []) {
    const name = typeof d?.name === 'string' ? d.name.trim().toLowerCase() : '';
    // Un comodín (*.ejemplo.es) no es una dirección que se pueda visitar
    if (!name || name.startsWith('*') || d.status !== 'active' || isExcluded(name, excluded)) continue;
    active.add(name);
    targets.set(name, { name, url: `https://${name}/` });
  }
  for (const site of sites ?? []) {
    let u;
    try {
      u = new URL(site.url);
    } catch {
      continue;
    }
    const folder = u.pathname.replace(/\/$/, '');
    // En un dominio suspendido o excluido tampoco se vigila la carpeta
    if (!folder || !active.has(bareHost(u.hostname))) continue;
    const name = `${u.hostname}${folder}`;
    targets.set(name, { name, url: `${u.origin}${folder}/` });
  }
  return [...targets.values()];
}

/** @returns {Promise<Array<{ name, url, state, code, detail }>>} */
export async function checkWebs(targets, check = checkWeb) {
  const results = [];
  const queue = [...targets];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) results.push({ ...t, ...(await check(t.url)) });
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}
