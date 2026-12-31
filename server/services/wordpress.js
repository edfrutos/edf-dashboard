/**
 * Vulnerabilidades conocidas en los WordPress del servidor.
 *
 * - El inventario (versión de WordPress, plugins y temas de cada instalación) sale de WP Toolkit,
 *   a través de la pasarela de línea de comandos de la API REST de Plesk.
 * - Las vulnerabilidades, de la base pública de Wordfence Intelligence (WORDFENCE_API_KEY, gratuita).
 *   Se descarga la base entera y se compara aquí: a Wordfence no le llega qué webs ni qué plugins hay.
 *
 * WP Toolkit tiene su propio escáner, pero no lo expone ni por su línea de comandos ni por su API REST.
 *
 * De paso, la misma lista trae qué plugins y temas tienen versión nueva (`updates` de cada web), tal como
 * WordPress la comprobó la última vez: así se ve también en el panel principal. La del propio WordPress y la
 * fecha de esa comprobación (`updatesCheckedAt`) salen de lo que guarda WordPress (sus «transients»).
 */
import fs from 'fs/promises';
import path from 'path';
import { runPleskCli } from './plesk.js';
import { DATA_DIR } from './servers.js';

export const DEFAULT_WORDPRESS_FILE = path.join(DATA_DIR, 'wordpress.json');
export const WORDFENCE_FEED_URL = 'https://www.wordfence.com/api/intelligence/v3/vulnerabilities/production';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
/** Las bases de vulnerabilidades cambian a diario: dos comprobaciones al día bastan */
export const SCAN_INTERVAL_MS = 12 * HOUR_MS;
/** Primera comprobación tras arrancar: después de la del SSL, sin competir con el arranque */
const FIRST_SCAN_MS = 10 * MINUTE_MS;
/** La base se reutiliza durante este tiempo (Wordfence limita las descargas) */
const FEED_CACHE_MS = 6 * HOUR_MS;
/** La base completa pesa decenas de MB */
const FEED_TIMEOUT_MS = 5 * MINUTE_MS;
/** Mínimo entre dos comprobaciones pedidas desde el panel */
export const MANUAL_SCAN_COOLDOWN_MS = MINUTE_MS;

/** Gravedades que se avisan por Telegram y correo; el resto solo se muestra en el panel */
export const ALERT_RATINGS = ['Critical', 'High'];
const RATING_ORDER = { Critical: 4, High: 3, Medium: 2, Low: 1, None: 0 };

/* ---------- Versiones ---------- */

const versionParts = (v) =>
  String(v)
    .trim()
    .replace(/^v/i, '')
    .split(/[.\-+_]/)
    .filter(Boolean)
    .map((p) => (/^\d+$/.test(p) ? Number(p) : p.toLowerCase()));

/**
 * Compara dos versiones (-1, 0, 1). Las partes de texto (beta, rc…) van antes que los números:
 * 1.0-beta < 1.0 = 1.0.0 < 1.0.1.
 */
export function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    let x = pa[i];
    let y = pb[i];
    if (x === undefined) x = typeof y === 'string' ? Infinity : 0;
    if (y === undefined) y = typeof x === 'string' ? Infinity : 0;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
    if (typeof x === 'number') return 1;
    if (typeof y === 'number') return -1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** Si una versión está en un tramo de Wordfence ({ from_version, from_inclusive, to_version, to_inclusive }); «*» = sin límite */
export function inRange(version, range) {
  const from = range?.from_version;
  const to = range?.to_version;
  if (from === undefined || to === undefined) return false;
  if (from !== '*') {
    const c = compareVersions(version, from);
    if (c < 0 || (c === 0 && !range.from_inclusive)) return false;
  }
  if (to !== '*') {
    const c = compareVersions(version, to);
    if (c > 0 || (c === 0 && !range.to_inclusive)) return false;
  }
  return true;
}

/* ---------- Base de Wordfence ---------- */

/**
 * Recorre la base sin cargarla entera en memoria: el JSON es un objeto { uuid: registro, … } y cada
 * registro se separa por su nivel de anidamiento y se analiza por separado.
 * @param {AsyncIterable<string>} chunks texto de la respuesta, en trozos
 * @param {(record: object) => void} onRecord
 */
export async function forEachFeedRecord(chunks, onRecord) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let capturing = false;
  let buffer = '';
  for await (const chunk of chunks) {
    let from = 0;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (inString) {
        if (escaped) escaped = false;
        else if (c === 92) escaped = true; // \
        else if (c === 34) inString = false; // "
        continue;
      }
      if (c === 34) {
        inString = true;
      } else if (c === 123 || c === 91) {
        // { [
        depth++;
        if (depth === 2 && c === 123) {
          capturing = true;
          from = i;
          buffer = '';
        }
      } else if (c === 125 || c === 93) {
        // } ]
        if (depth === 2 && capturing) {
          buffer += chunk.slice(from, i + 1);
          capturing = false;
          onRecord(JSON.parse(buffer));
          buffer = '';
        }
        depth--;
      }
    }
    if (capturing) buffer += chunk.slice(from);
  }
  if (capturing || depth !== 0) throw new Error('La base de vulnerabilidades llegó incompleta');
}

const softwareKey = (type, slug) => `${type}:${String(slug).toLowerCase()}`;

/** Lo que se guarda de cada vulnerabilidad para un programa concreto */
function reduce(record, software) {
  const link = Array.isArray(record.references) ? record.references.find((r) => typeof r === 'string') : null;
  return {
    id: String(record.id),
    title: String(record.title ?? 'Vulnerabilidad sin título'),
    rating: typeof record.cvss?.rating === 'string' ? record.cvss.rating : null,
    score: typeof record.cvss?.score === 'number' ? record.cvss.score : null,
    cve: typeof record.cve === 'string' ? record.cve : null,
    link: link ?? null,
    published: typeof record.published === 'string' ? record.published : null,
    ranges: Object.values(software.affected_versions ?? {}),
    patched: !!software.patched,
    patchedVersions: Array.isArray(software.patched_versions) ? software.patched_versions.map(String) : [],
  };
}

/**
 * Descarga la base de Wordfence y guarda solo lo que afecta a los programas pedidos. La reutiliza
 * durante FEED_CACHE_MS si cubre lo que se pide (varios servidores, o una comprobación manual).
 */
export class VulnFeed {
  /** @param {object} [opts] opts.apiKey: sin ella, WORDFENCE_API_KEY del entorno (se lee cada vez) */
  constructor({ apiKey, fetchChunks = downloadFeed, now = () => Date.now(), cacheMs = FEED_CACHE_MS } = {}) {
    this.explicitKey = apiKey;
    this.fetchChunks = fetchChunks;
    this.now = now;
    this.cacheMs = cacheMs;
    this.index = new Map();
    this.covered = new Set();
    this.fetchedAt = null;
    this.pending = null;
  }

  get apiKey() {
    return String(this.explicitKey ?? process.env.WORDFENCE_API_KEY ?? '').trim();
  }

  get configured() {
    return this.apiKey !== '';
  }

  /**
   * @param {Set<string>} keys «tipo:slug» de los programas instalados
   * @returns {Promise<Map<string, Array>>} vulnerabilidades por «tipo:slug» (solo de los pedidos)
   */
  async lookup(keys) {
    if (!this.configured) throw new Error('Falta WORDFENCE_API_KEY en el .env');
    const fresh = this.fetchedAt !== null && this.now() - this.fetchedAt < this.cacheMs;
    if (fresh && [...keys].every((k) => this.covered.has(k))) return this.index;
    // Una descarga a la vez: si otra ya va en camino, se espera y se vuelve a mirar
    if (this.pending) {
      await this.pending.catch(() => {});
      return this.lookup(keys);
    }
    const wanted = new Set([...this.covered, ...keys]);
    this.pending = this.download(wanted).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  async download(wanted) {
    const index = new Map();
    await forEachFeedRecord(this.fetchChunks(this.apiKey), (record) => {
      if (record?.informational) return;
      for (const software of Array.isArray(record?.software) ? record.software : []) {
        if (!software?.slug || !software.type) continue;
        const key = softwareKey(software.type, software.slug);
        if (!wanted.has(key)) continue;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(reduce(record, software));
      }
    });
    this.index = index;
    this.covered = wanted;
    this.fetchedAt = this.now();
    return index;
  }
}

/** Descarga la base por trozos de texto (fetch descomprime gzip por su cuenta) */
async function* downloadFeed(apiKey) {
  const res = await fetch(WORDFENCE_FEED_URL, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403) throw new Error('Wordfence no acepta la clave (revisa WORDFENCE_API_KEY)');
  if (res.status === 429) throw new Error('Wordfence limita las descargas: se reintentará más tarde');
  if (!res.ok || !res.body) throw new Error(`Wordfence respondió ${res.status}`);
  const decoder = new TextDecoder();
  for await (const bytes of res.body) yield decoder.decode(bytes, { stream: true });
  const rest = decoder.decode();
  if (rest) yield rest;
}

/* ---------- Inventario con WP Toolkit ---------- */

/** Timeout de cada llamada: WP-CLI arranca WordPress en cada una */
const CLI_TIMEOUT_MS = 2 * MINUTE_MS;

export async function wpToolkit(server, args) {
  const { code, stdout, stderr } = await runPleskCli(server, 'extension', ['--call', 'wp-toolkit', ...args], { timeout: CLI_TIMEOUT_MS });
  if (code !== 0) {
    const message = String(stderr || stdout || '').trim().split('\n').slice(-1)[0];
    throw new Error(`WP Toolkit: ${message || `código ${code}`}`);
  }
  return String(stdout ?? '');
}

/**
 * Instalaciones de `plesk ext wp-toolkit --list` (tabla de texto). De cada fila se toma el id (primera
 * columna), la dirección y, al final, el nombre y la versión de WordPress.
 */
export function parseInstallations(stdout) {
  const sites = [];
  for (const line of String(stdout).split('\n')) {
    const m = line.match(/^\s*(\d+)\s.*?\s(https?:\/\/\S+)(?:\s+(.*?))?\s+(\S+)\s*$/);
    if (!m) continue;
    const [, id, url, name, version] = m;
    let label = url;
    try {
      const u = new URL(url);
      label = `${u.hostname}${u.pathname.replace(/\/$/, '')}`;
    } catch {
      /* se queda la dirección tal cual */
    }
    sites.push({
      id: Number(id),
      url,
      host: label,
      name: (name ?? '').trim() || label,
      version: /^\d+(\.\d+)*/.test(version) ? version : null,
    });
  }
  return sites;
}

/** Salida de `wp plugin list --format=json` (o theme): la última línea que sea un array JSON */
export function parseWpCliList(stdout) {
  const lines = String(stdout).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('['));
  for (const line of lines.reverse()) {
    try {
      const data = JSON.parse(line);
      if (Array.isArray(data)) return data.filter((d) => d && typeof d.name === 'string');
    } catch {
      /* era un aviso de PHP que empieza por «[» */
    }
  }
  throw new Error('WP-CLI no devolvió la lista');
}

/**
 * WP-CLI anteriores a la 2.5 no conocen --skip-update-check. Si lo rechazan, se pide la lista sin él
 * (y sin preguntar más en este proceso).
 */
let skipUpdateCheck = true;
export const resetWpCliSupport = () => {
  skipUpdateCheck = true;
};

const listArgs = (siteId, what) => [
  '--wp-cli',
  '-instance-id',
  String(siteId),
  '--',
  what,
  'list',
  '--format=json',
  '--fields=name,title,status,version,update,update_version',
  // Solo se leen las versiones: no hace falta ejecutar el código de los plugins ni del tema
  '--skip-plugins',
  '--skip-themes',
  // Las actualizaciones se leen de lo que WordPress ya comprobó. Sin esto, WP-CLI borra esa lista y la
  // vuelve a pedir sin los plugins cargados, y se pierden los avisos de los plugins de pago (Divi, etc.)
  ...(skipUpdateCheck ? ['--skip-update-check'] : []),
];

async function wpCliList(server, siteId, what) {
  try {
    return parseWpCliList(await wpToolkit(server, listArgs(siteId, what)));
  } catch (err) {
    if (!skipUpdateCheck || !/skip-update-check/.test(err.message)) throw err;
    skipUpdateCheck = false;
    return parseWpCliList(await wpToolkit(server, listArgs(siteId, what)));
  }
}

/** Campo `update` de WP-CLI: available (hay versión nueva), unavailable (no se puede instalar: PHP o WordPress viejos) o none */
const updateOf = (p) => (p.update === 'available' || p.update === 'unavailable' ? p.update : null);

/** WordPress, plugins y temas de una instalación (lanza si WP-CLI falla) */
export async function fetchSiteSoftware(server, site) {
  const software = [];
  if (site.version) software.push({ type: 'core', slug: 'wordpress', name: 'WordPress', version: site.version, status: 'active' });
  for (const what of ['plugin', 'theme']) {
    for (const p of await wpCliList(server, site.id, what)) {
      const item = { type: what, slug: p.name, name: p.title || p.name, version: p.version || null, status: p.status || null };
      const update = updateOf(p);
      if (update) Object.assign(item, { update, updateVersion: p.update_version ? String(p.update_version) : null });
      software.push(item);
    }
  }
  return software;
}

/** Una instalación con su software, o con el error si no se pudo leer */
export async function inspectSite(server, site) {
  try {
    return { ...site, ok: true, software: await fetchSiteSoftware(server, site) };
  } catch (err) {
    return { ...site, ok: false, error: err.message, software: [] };
  }
}

/** Salida de `wp transient get … --format=json`: el objeto, o null si WordPress no lo tiene guardado */
export function parseTransient(stdout) {
  const lines = String(stdout).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{'));
  for (const line of lines.reverse()) {
    try {
      return JSON.parse(line);
    } catch {
      /* no era el objeto */
    }
  }
  return null;
}

/** Solo lee lo que WordPress guardó: `wp core check-update` forzaría otra comprobación */
async function readTransient(server, siteId, name) {
  const args = ['transient', 'get', name, '--network', '--format=json', '--skip-plugins', '--skip-themes'];
  return parseTransient(await wpToolkit(server, ['--wp-cli', '-instance-id', String(siteId), '--', ...args]));
}

/** La versión más alta de WordPress que se ofrece por encima de la instalada, o null */
export function coreUpdate(transient, version) {
  const offers = Array.isArray(transient?.updates) ? transient.updates : Object.values(transient?.updates ?? {});
  const versions = offers
    .filter((o) => o?.response === 'upgrade' || o?.response === 'autoupdate')
    .map((o) => String(o.version ?? o.current ?? ''))
    .filter((v) => /^\d/.test(v) && compareVersions(v, version) > 0);
  return versions.sort(compareVersions).at(-1) ?? null;
}

/**
 * Añade a una instalación la actualización de WordPress y cuándo buscó actualizaciones por última vez
 * (`updatesCheckedAt`; null = no consta que lo haya hecho). Si no se puede leer, la web sigue siendo válida.
 */
async function withUpdateChecks(server, site) {
  const read = async (name) => {
    try {
      return await readTransient(server, site.id, name);
    } catch (err) {
      console.error(`[wordpress] ${site.host}: no se pudo leer ${name}: ${err.message}`);
      return undefined;
    }
  };
  const core = await read('update_core');
  const plugins = await read('update_plugins');
  const newVersion = site.version ? coreUpdate(core, site.version) : null;
  const software = newVersion
    ? site.software.map((sw) => (sw.type === 'core' ? { ...sw, update: 'available', updateVersion: newVersion } : sw))
    : site.software;
  if (plugins === undefined) return { ...site, software };
  const seconds = Number(plugins?.last_checked);
  return { ...site, software, updatesCheckedAt: seconds > 0 ? seconds * 1000 : null };
}

/**
 * Inventario de un servidor: cada instalación con su WordPress, plugins y temas. Si una instalación
 * falla, se marca con su error y se sigue con las demás.
 */
export async function fetchInventory(server) {
  const sites = parseInstallations(await wpToolkit(server, ['--list']));
  const result = [];
  for (const site of sites) {
    const inspected = await inspectSite(server, site);
    result.push(inspected.ok ? await withUpdateChecks(server, inspected) : inspected);
  }
  return result;
}

/* ---------- Cruce ---------- */

const worse = (a, b) => (RATING_ORDER[a.rating] ?? -1) - (RATING_ORDER[b.rating] ?? -1) || (a.score ?? -1) - (b.score ?? -1);

/** Versión que corrige un fallo partiendo de la instalada: la menor de las corregidas que sea mayor */
function fixFor(vuln, version) {
  const candidates = vuln.patchedVersions.filter((v) => compareVersions(v, version) > 0).sort(compareVersions);
  return candidates[0] ?? null;
}

/**
 * Lo que tiene versión nueva, según la última comprobación de WordPress: primero el propio WordPress, luego
 * los plugins y temas activos y, dentro, por nombre. `unavailable` = hay versión nueva pero exige un PHP o un WordPress más recientes.
 * @returns {Array<{ type, slug, name, version, updateVersion, status, available }>}
 */
export function pendingUpdates(software) {
  return software
    .filter((sw) => sw.update === 'available' || sw.update === 'unavailable')
    .map(({ type, slug, name, version, updateVersion, status, update }) => ({
      type,
      slug,
      name,
      version,
      updateVersion: updateVersion ?? null,
      status,
      available: update === 'available',
    }))
    .sort((a, b) => Number(b.type === 'core') - Number(a.type === 'core') || Number(a.status === 'inactive') - Number(b.status === 'inactive') || a.name.localeCompare(b.name, 'es'));
}

/**
 * Cruza el inventario con la base: de cada instalación, los programas con fallos conocidos.
 * @returns {Array} sitios con { items: [{ type, slug, name, version, status, fixedIn, unpatched, vulns }], updates }
 */
export function matchInventory(sites, index) {
  return sites.map((site) => {
    if (!site.ok) return { ...site, software: undefined, checked: 0, items: [], updates: [] };
    const items = [];
    for (const sw of site.software) {
      if (!sw.version) continue;
      const vulns = (index.get(softwareKey(sw.type, sw.slug)) ?? []).filter((v) => v.ranges.some((r) => inRange(sw.version, r)));
      if (vulns.length === 0) continue;
      const fixes = vulns.map((v) => fixFor(v, sw.version));
      const unpatched = fixes.some((f) => f === null);
      items.push({
        type: sw.type,
        slug: sw.slug,
        name: sw.name,
        version: sw.version,
        status: sw.status,
        fixedIn: unpatched ? null : fixes.sort(compareVersions).at(-1),
        unpatched,
        vulns: vulns
          .map(({ id, title, rating, score, cve, link, published }) => ({ id, title, rating, score, cve, link, published }))
          .sort((a, b) => worse(b, a)),
      });
    }
    items.sort((a, b) => worse(b.vulns[0], a.vulns[0]));
    return { ...site, software: undefined, checked: site.software.length, items, updates: pendingUpdates(site.software) };
  });
}

/** Sin la base de fallos: las webs con sus actualizaciones de ahora y las vulnerabilidades de la vez anterior */
function keepVulnerabilities(sites, previous) {
  const before = new Map((previous ?? []).map((s) => [s.id, s.items]));
  return matchInventory(sites, new Map()).map((s) => (s.ok ? { ...s, items: before.get(s.id) ?? [] } : s));
}

/* ---------- Comprobación periódica ---------- */

/**
 * Comprueba los WordPress de un servidor cada SCAN_INTERVAL_MS, guarda el último resultado en disco
 * (para el panel tras un reinicio) y avisa a quien escuche con onScan() (los avisos por correo y Telegram).
 */
export class WordPressScanner {
  constructor({ fetchInventory: inventory, feed, file = null, now = () => Date.now(), intervalMs = SCAN_INTERVAL_MS, firstDelayMs = FIRST_SCAN_MS }) {
    this.fetchInventory = inventory;
    this.feed = feed;
    this.file = file;
    this.now = now;
    this.intervalMs = intervalMs;
    this.firstDelayMs = firstDelayMs;
    this.listeners = new Set();
    this.lastScanAt = null;
    /** Última lista de webs leída: posterior a lastScanAt si después falló solo la base de fallos */
    this.updatesAt = null;
    this.lastError = null;
    this.sites = null;
    this.inflight = null;
    this.timer = null;
    this.nextScanAt = null;
    this.lastManualAt = 0;
    this.writing = Promise.resolve();
  }

  get configured() {
    return this.feed.configured;
  }

  onScan(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Una comprobación a la vez: si ya hay una en marcha, se devuelve esa */
  scan() {
    if (!this.inflight) {
      this.inflight = this.run().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  async run() {
    let result;
    let sites = null;
    try {
      sites = await this.fetchInventory();
      const keys = new Set(sites.flatMap((s) => s.software.map((sw) => softwareKey(sw.type, sw.slug))));
      const index = await this.feed.lookup(keys);
      result = { ok: true, at: this.now(), sites: matchInventory(sites, index) };
      this.sites = result.sites;
      this.lastScanAt = result.at;
      this.updatesAt = result.at;
      this.lastError = null;
    } catch (err) {
      console.error('[wordpress] No se pudieron comprobar las vulnerabilidades:', err.message);
      result = { ok: false, at: this.now(), error: err.message };
      this.lastError = { at: result.at, message: err.message };
      if (sites) {
        // Falló solo la base de fallos: las actualizaciones y las webs que no se pueden leer sí se saben
        result.sites = keepVulnerabilities(sites, this.sites);
        // Sin ninguna comprobación completa no se guardan: parecería que no hay vulnerabilidades
        if (this.lastScanAt !== null) {
          this.sites = result.sites;
          this.updatesAt = result.at;
        }
      }
    }
    this.save();
    for (const listener of this.listeners) {
      try {
        await listener(result);
      } catch (err) {
        console.error('[wordpress] Error al avisar:', err.message);
      }
    }
    return result;
  }

  /** Comprobación pedida desde el panel. @returns {{ started: boolean, retryInMs?: number }} */
  requestScan() {
    if (this.inflight) return { started: false };
    const wait = this.lastManualAt + MANUAL_SCAN_COOLDOWN_MS - this.now();
    if (wait > 0) return { started: false, retryInMs: wait };
    this.lastManualAt = this.now();
    this.scan();
    this.schedule(this.intervalMs);
    return { started: true };
  }

  schedule(delay) {
    clearTimeout(this.timer);
    this.nextScanAt = this.now() + delay;
    this.timer = setTimeout(async () => {
      await this.scan();
      this.schedule(this.intervalMs);
    }, delay);
    this.timer.unref?.();
  }

  /** Sin WORDFENCE_API_KEY no hace nada: el panel explica cómo activarlo */
  async start() {
    await this.load();
    if (!this.configured) return false;
    // Tras un reinicio (cada despliegue reinicia) se respeta el intervalo desde la última comprobación
    const due = this.lastScanAt === null ? 0 : this.lastScanAt + this.intervalMs - this.now();
    this.schedule(Math.max(this.firstDelayMs, due));
    return true;
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.nextScanAt = null;
  }

  status() {
    return {
      configured: this.configured,
      scanning: !!this.inflight,
      lastScanAt: this.lastScanAt,
      updatesAt: this.updatesAt,
      nextScanAt: this.nextScanAt,
      error: this.lastError && (this.lastScanAt === null || this.lastError.at > this.lastScanAt) ? this.lastError : null,
      sites: this.sites,
    };
  }

  async load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (Number.isFinite(data?.lastScanAt) && Array.isArray(data.sites)) {
        this.lastScanAt = data.lastScanAt;
        this.updatesAt = Number.isFinite(data.updatesAt) ? data.updatesAt : data.lastScanAt;
        this.sites = data.sites;
      }
      if (Number.isFinite(data?.lastError?.at)) this.lastError = { at: data.lastError.at, message: String(data.lastError.message ?? '') };
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[wordpress] No se pudo leer el último resultado:', err.message);
    }
  }

  /** Escritura atómica y en serie, como el resto de ficheros de data/ */
  save() {
    if (!this.file) return this.writing;
    const file = this.file;
    const content = JSON.stringify({ version: 1, lastScanAt: this.lastScanAt, updatesAt: this.updatesAt, lastError: this.lastError, sites: this.sites });
    this.writing = this.writing.then(async () => {
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        const tmp = `${file}.tmp`;
        await fs.writeFile(tmp, content);
        await fs.rename(tmp, file);
      } catch (err) {
        console.error('[wordpress] No se pudo guardar el resultado:', err.message);
      }
    });
    return this.writing;
  }
}
