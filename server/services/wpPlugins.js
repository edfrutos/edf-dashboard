/**
 * Plugins y temas de WordPress desde el panel: buscar en qué webs está uno y actualizarlo en todas con un ZIP
 * (lo mismo que scripts/wp-plugin-update.sh para plugins). Pensado para los de pago (WP Rocket, Divi…), que no
 * salen de wordpress.org.
 *
 * - La lista de plugins de cada web es la de la última revisión (la de vulnerabilidades o «Actualizar lista»),
 *   guardada en data/wordpress-inventory.json.
 * - El ZIP se sube desde el navegador y se guarda en /tmp con permisos de lectura: WP-CLI se ejecuta con el
 *   usuario de cada web y solo puede leer su carpeta y /tmp. Por eso solo funciona en el servidor donde está
 *   el panel, y el servicio necesita PrivateTmp=false y /tmp en ReadWritePaths (docs/actualizar-plugins.md).
 * - Cada actualización es un trabajo en segundo plano, de uno en uno; el navegador consulta su progreso.
 */
import crypto from 'crypto';
import fs from 'fs/promises';
import { createWriteStream } from 'fs';
import path from 'path';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { inspectSite, wpToolkit } from './wordpress.js';

const MINUTE_MS = 60 * 1000;
/** Un plugin pesa unos pocos MB; los más grandes (constructores visuales) rondan los 30 */
export const MAX_ZIP_BYTES = 100 * 1024 * 1024;
/** Un ZIP subido que no se usa se borra pasado este tiempo */
export const UPLOAD_TTL_MS = 60 * MINUTE_MS;
const UPLOAD_PREFIX = 'edf-plugin-';
/** Como el slug de WordPress: la carpeta del plugin o del tema (Divi va con mayúscula) */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
/**
 * Un plugin subido con una carpeta de más (plugins/divi-mega-menu/divi-mega-menu/…) sale en WP-CLI con el
 * nombre de las dos: «divi-mega-menu/divi-mega-menu». Se acepta para poder corregirlo.
 */
const NESTED_SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]{0,99}(\/[a-z0-9][a-z0-9._-]{0,99}){1,2}$/i;
/** Carpeta de wp-content/plugins (o themes) que sustituye el ZIP: la primera del slug */
export const topFolder = (slug) => String(slug).split('/')[0];
/** Lo que se puede actualizar: el tipo es el comando de WP-CLI (`wp plugin …`, `wp theme …`) */
export const TYPES = ['plugin', 'theme'];
const NOUN = { plugin: 'plugin', theme: 'tema' };

/** Error que se responde al navegador con su código (400, 409…) y el mensaje tal cual */
export class PluginError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/* ---------- ZIP ---------- */

/**
 * Carpetas de primer nivel de un ZIP, leyendo su directorio central (sin descomprimir nada).
 * Lanza PluginError si no es un ZIP válido.
 */
export async function zipTopFolders(file) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    // El final del directorio central está en los últimos 22 bytes más un comentario de hasta 64 KiB
    const tailSize = Math.min(size, 22 + 0xffff);
    const tail = Buffer.alloc(tailSize);
    await handle.read(tail, 0, tailSize, size - tailSize);
    let eocd = -1;
    for (let i = tailSize - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new PluginError('El fichero no es un ZIP válido');
    const entries = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdOffset === 0xffffffff || cdOffset + cdSize > size) throw new PluginError('El ZIP está dañado o es demasiado grande');
    const cd = Buffer.alloc(cdSize);
    await handle.read(cd, 0, cdSize, cdOffset);
    const folders = new Set();
    let pos = 0;
    for (let n = 0; n < entries; n++) {
      if (pos + 46 > cd.length || cd.readUInt32LE(pos) !== 0x02014b50) throw new PluginError('El ZIP está dañado');
      const nameLen = cd.readUInt16LE(pos + 28);
      const extraLen = cd.readUInt16LE(pos + 30);
      const commentLen = cd.readUInt16LE(pos + 32);
      const name = cd.toString('utf8', pos + 46, pos + 46 + nameLen);
      const slash = name.indexOf('/');
      if (slash > 0 && !name.startsWith('__MACOSX')) folders.add(name.slice(0, slash));
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return [...folders].sort();
  } finally {
    await handle.close();
  }
}

/* ---------- /tmp ---------- */

/**
 * Motivo por el que no se pueden subir ZIP, o null si se puede. WP-CLI tiene que ver el fichero en el /tmp
 * de verdad: con PrivateTmp el panel tiene uno propio, y con ProtectSystem=strict no puede escribir en él.
 */
export async function uploadProblem({ tmpDir = '/tmp', mountinfo = '/proc/self/mountinfo' } = {}) {
  try {
    const mounts = await fs.readFile(mountinfo, 'utf8');
    // Campos: id padre mayor:menor raíz punto-de-montaje… Con PrivateTmp, la raíz es …/systemd-private-…/tmp
    const privateTmp = mounts.split('\n').some((line) => {
      const fields = line.split(' ');
      return fields[4] === tmpDir && fields[3]?.includes('systemd-private-');
    });
    if (privateTmp) return 'El servicio tiene PrivateTmp=true: WordPress no vería el ZIP. Cambia el servicio como explica docs/actualizar-plugins.md.';
  } catch {
    /* sin /proc (macOS, tests): se prueba solo la escritura */
  }
  const probe = path.join(tmpDir, `${UPLOAD_PREFIX}probe-${process.pid}`);
  try {
    await fs.writeFile(probe, '');
    await fs.rm(probe, { force: true });
  } catch (err) {
    return `El panel no puede escribir en ${tmpDir} (${err.code ?? err.message}): añade ${tmpDir} a ReadWritePaths del servicio (docs/actualizar-plugins.md).`;
  }
  return null;
}

/* ---------- Gestor ---------- */

const now = () => Date.now();

/** ¿Responde la portada? (2xx o 3xx) */
async function siteResponds(url) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20 * 1000) });
    return { ok: res.status < 400, code: res.status };
  } catch (err) {
    return { ok: false, code: null, error: err.cause?.code ?? err.name };
  }
}

/** Versión y estado de un plugin o tema en una instalación (null si no está) */
async function softwareState(server, siteId, type, slug) {
  try {
    const out = await wpToolkit(server, ['--wp-cli', '-instance-id', String(siteId), '--', type, 'get', slug, '--fields=version,status', '--format=json']);
    const line = out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{')).at(-1);
    const data = line ? JSON.parse(line) : null;
    return data ? { version: data.version ?? null, status: data.status ?? null } : null;
  } catch {
    return null;
  }
}

async function isMultisite(server, siteId) {
  try {
    await wpToolkit(server, ['--wp-cli', '-instance-id', String(siteId), '--', 'core', 'is-installed', '--network']);
    return true;
  } catch {
    return false;
  }
}

export class PluginManager {
  /**
   * @param {object} opts
   * @param {() => object} opts.getServer servidor al que preguntar (se lee en cada uso: puede cambiar)
   * @param {string|null} [opts.file] JSON con la última lista de plugins; null = solo en memoria
   * @param {boolean|(() => boolean)} [opts.local] true si el servidor es en el que está el panel (solo así se puede subir un ZIP)
   * @param {() => Promise<Array>} [opts.fetchAll] lee todas las webs (para «Actualizar lista»)
   * @param {(job) => Promise|void} [opts.onJobDone] al terminar una actualización (aviso por Telegram y correo, nueva revisión)
   */
  constructor({ getServer, file = null, local = false, tmpDir = '/tmp', mountinfo = '/proc/self/mountinfo', checkSite = siteResponds, onJobDone = null, inspect = inspectSite, fetchAll = null }) {
    this.getServer = getServer;
    this.file = file;
    this.isLocal = typeof local === 'function' ? local : () => local;
    this.fetchAll = fetchAll;
    this.tmpDir = tmpDir;
    this.mountinfo = mountinfo;
    this.checkSite = checkSite;
    this.onJobDone = onJobDone;
    this.inspect = inspect;
    this.refreshError = null;
    this.inventory = null; // { at, sites }
    this.refreshing = null;
    this.uploads = new Map();
    this.job = null;
    this.writing = Promise.resolve();
  }

  /* --- lista de plugins --- */

  /** La revisión de vulnerabilidades (o «Actualizar lista») deja aquí lo que ha leído */
  setInventory(sites, at = now()) {
    this.inventory = { at, sites };
    this.save();
  }

  /** Vuelve a leer todas las webs. Una a la vez: si ya hay una en marcha, se devuelve esa. */
  refresh() {
    if (!this.refreshing) {
      this.refreshing = Promise.resolve()
        .then(() => this.fetchAll())
        .then((sites) => {
          this.refreshError = null;
          this.setInventory(sites);
        })
        .catch((err) => {
          console.error('[plugins] No se pudo leer la lista de plugins:', err.message);
          this.refreshError = { at: now(), message: err.message };
        })
        .finally(() => {
          this.refreshing = null;
        });
    }
    return this.refreshing;
  }

  /**
   * Plugins y temas cuyo slug o nombre contienen el texto, con las webs donde están.
   * @returns {{ results: Array<{ type, slug, title, sites: Array }>, failed: string[] }}
   */
  search(q) {
    const term = String(q ?? '').trim().toLowerCase();
    const sites = this.inventory?.sites ?? [];
    const failed = sites.filter((s) => !s.ok).map((s) => s.host);
    if (!term) return { results: [], failed };
    const found = new Map();
    for (const site of sites) {
      for (const sw of site.software ?? []) {
        if (!TYPES.includes(sw.type)) continue;
        if (!sw.slug.toLowerCase().includes(term) && !String(sw.name ?? '').toLowerCase().includes(term)) continue;
        const key = `${sw.type}:${sw.slug}`;
        if (!found.has(key)) found.set(key, { type: sw.type, slug: sw.slug, title: sw.name || sw.slug, sites: [] });
        found.get(key).sites.push({ id: site.id, host: site.host, url: site.url, version: sw.version, status: sw.status });
      }
    }
    // Primero los plugins, luego los temas; dentro, en el orden en que aparecen
    const results = [...found.values()].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
    return { results, failed };
  }

  /* --- subida --- */

  async uploadProblem() {
    if (!this.isLocal()) return 'Solo se pueden subir plugins al servidor donde está instalado el panel.';
    return uploadProblem({ tmpDir: this.tmpDir, mountinfo: this.mountinfo });
  }

  /**
   * Guarda en /tmp el ZIP que llega en la petición y comprueba que es un ZIP.
   * @param {import('stream').Readable} body
   * @returns {Promise<{ id, name, size, folders }>}
   */
  async receiveUpload(body, name = 'plugin.zip') {
    const problem = await this.uploadProblem();
    if (problem) throw new PluginError(problem, 409);
    await this.purgeUploads();
    const id = crypto.randomBytes(16).toString('hex');
    const file = path.join(this.tmpDir, `${UPLOAD_PREFIX}${id}.zip`);
    let size = 0;
    const limit = new Transform({
      transform(chunk, _enc, done) {
        size += chunk.length;
        if (size > MAX_ZIP_BYTES) return done(new PluginError(`El ZIP supera ${MAX_ZIP_BYTES / 1024 / 1024} MB`, 413));
        done(null, chunk);
      },
    });
    try {
      // 644: lo tiene que leer el usuario de cada web; nadie más puede cambiarlo (/tmp tiene el bit sticky)
      await pipeline(body, limit, createWriteStream(file, { mode: 0o644, flags: 'wx' }));
      await fs.chmod(file, 0o644);
      const folders = await zipTopFolders(file);
      if (folders.length === 0) throw new PluginError('El ZIP no tiene ninguna carpeta: un plugin o un tema va dentro de la suya (p. ej. wp-rocket/ o Divi/)');
      const upload = { id, file, name: path.basename(String(name)).slice(0, 200), size, folders, at: now() };
      this.uploads.set(id, upload);
      return { id, name: upload.name, size, folders };
    } catch (err) {
      await fs.rm(file, { force: true });
      throw err instanceof PluginError ? err : new PluginError(`No se pudo guardar el ZIP: ${err.message}`, 500);
    }
  }

  /** Borra los ZIP caducados (los suyos y los que quedaran de un arranque anterior) */
  async purgeUploads() {
    const limit = now() - UPLOAD_TTL_MS;
    for (const [id, u] of this.uploads) {
      if (u.at < limit && this.job?.uploadId !== id) await this.dropUpload(id);
    }
    try {
      for (const name of await fs.readdir(this.tmpDir)) {
        if (!name.startsWith(UPLOAD_PREFIX) || [...this.uploads.values()].some((u) => path.basename(u.file) === name)) continue;
        const file = path.join(this.tmpDir, name);
        const stat = await fs.stat(file).catch(() => null);
        if (stat && stat.mtimeMs < limit) await fs.rm(file, { force: true });
      }
    } catch {
      /* /tmp ilegible: no hay nada que limpiar */
    }
  }

  async dropUpload(id) {
    const upload = this.uploads.get(id);
    this.uploads.delete(id);
    if (upload) await fs.rm(upload.file, { force: true });
  }

  /* --- actualización --- */

  /**
   * Arranca la actualización de un plugin o tema con un ZIP subido. Devuelve enseguida; el progreso, en jobStatus().
   * Un tema nunca se activa desde aquí: activarlo cambiaría el aspecto de la web.
   * @param {{ type?: 'plugin'|'theme', uploadId: string, slug: string, siteIds: number[], activate: 'all'|'keep', confirm: string }} req
   */
  startUpdate({ type = 'plugin', uploadId, slug, siteIds, activate, confirm }) {
    if (this.job && !this.job.finishedAt) throw new PluginError('Ya hay una actualización en marcha', 409);
    if (!TYPES.includes(type)) throw new PluginError('Tipo no válido: plugin o theme');
    const noun = NOUN[type];
    const validSlug = typeof slug === 'string' && (SLUG_PATTERN.test(slug) || (type === 'plugin' && NESTED_SLUG_PATTERN.test(slug)));
    if (!validSlug) throw new PluginError(`${noun[0].toUpperCase()}${noun.slice(1)} no válido`);
    if (confirm !== slug) throw new PluginError(`Para confirmar, escribe exactamente «${slug}»`);
    if (activate !== 'all' && activate !== 'keep') throw new PluginError('Elige qué hacer con la activación');
    if (type === 'theme' && activate !== 'keep') throw new PluginError('Un tema no se activa desde aquí: cambiaría el aspecto de la web');
    const upload = this.uploads.get(String(uploadId));
    if (!upload) throw new PluginError('El ZIP ya no está en el servidor (caduca en 1 hora): vuelve a subirlo', 410);
    const folder = topFolder(slug);
    if (!upload.folders.includes(folder)) {
      throw new PluginError(`Dentro del ZIP no está la carpeta «${folder}» (contiene: ${upload.folders.join(', ')}). WordPress lo instalaría como otro ${noun}.`);
    }
    // Solo webs que ya lo tienen según la última lista
    const { results } = this.search(slug);
    const holders = new Map((results.find((r) => r.type === type && r.slug === slug)?.sites ?? []).map((s) => [s.id, s]));
    const ids = Array.isArray(siteIds) ? [...new Set(siteIds.map(Number))] : [];
    if (ids.length === 0) throw new PluginError('Elige al menos una web');
    const unknown = ids.filter((id) => !holders.has(id));
    if (unknown.length) throw new PluginError(`Alguna de las webs elegidas no tiene ese ${noun} según la última lista: actualízala y vuelve a intentarlo`);

    this.job = {
      id: crypto.randomBytes(8).toString('hex'),
      type,
      slug,
      /** Instalado con una carpeta de más: el ZIP la sustituye y el plugin pasa a llamarse como la de fuera */
      nested: slug !== folder,
      uploadId: upload.id,
      zipName: upload.name,
      activate,
      startedAt: now(),
      finishedAt: null,
      sites: ids.map((id) => {
        const s = holders.get(id);
        return { id, host: s.host, url: s.url, state: 'pending', before: s.version, statusBefore: s.status, after: null, statusAfter: null, http: null, message: null, fixedSlug: null };
      }),
    };
    this.running = this.runJob(this.job, upload);
    return this.jobStatus();
  }

  async runJob(job, upload) {
    const server = this.getServer();
    for (const site of job.sites) {
      site.state = 'running';
      try {
        const wp = (...args) => wpToolkit(server, ['--wp-cli', '-instance-id', String(site.id), '--', ...args]);
        const flags = ['--force'];
        if (job.type === 'plugin' && job.activate === 'all') flags.push((await isMultisite(server, site.id)) ? '--activate-network' : '--activate');
        await wp(job.type, 'install', upload.file, ...flags);
        let slug = job.slug;
        if (job.nested) {
          // La carpeta doble ya no existe: WordPress ve otro plugin, el de la carpeta de fuera (si el ZIP es normal)
          const folder = topFolder(job.slug);
          if (await softwareState(server, site.id, job.type, folder)) slug = folder;
          // El que estaba activo se ha quedado sin fichero: hay que activar el nuevo
          if (job.activate === 'keep' && slug !== job.slug && site.statusBefore?.startsWith('active')) {
            await wp('plugin', 'activate', slug, ...(site.statusBefore === 'active-network' ? ['--network'] : []));
          }
        }
        const state = await softwareState(server, site.id, job.type, slug);
        site.after = state?.version ?? null;
        site.statusAfter = state?.status ?? null;
        if (slug !== job.slug) site.fixedSlug = slug;
        const http = await this.checkSite(site.url);
        site.http = http.code;
        if (job.nested && !state) {
          site.state = 'warning';
          site.message = 'Instalado, pero no se encuentra el plugin después: revisa la web en WP Toolkit';
        } else if (job.nested && site.statusBefore?.startsWith('active') && !site.statusAfter?.startsWith('active')) {
          site.state = 'warning';
          site.message = `Carpeta corregida, pero el plugin ha quedado ${site.statusAfter ?? 'sin estado'}: actívalo en WP Toolkit`;
        } else if (http.ok) {
          site.state = 'ok';
          if (site.fixedSlug) site.message = `Carpeta doble corregida: ahora es «${site.fixedSlug}»`;
        } else {
          site.state = 'warning';
          site.message = http.code ? `Actualizado, pero la web responde HTTP ${http.code}: revísala` : `Actualizado, pero la web no responde (${http.error}): revísala`;
        }
      } catch (err) {
        site.state = 'error';
        site.message = err.message;
      }
    }
    job.finishedAt = now();
    const summary = this.jobStatus();
    console.log(`[plugins] ${NOUN[job.type]} ${job.slug} (${job.zipName}): ${job.sites.map((s) => `${s.host} ${s.state}`).join(', ')}`);
    await this.dropUpload(upload.id);
    // La lista de plugins de las webs tocadas ya no vale: se vuelven a leer
    await this.refreshSites(job.sites.map((s) => s.id));
    try {
      await this.onJobDone?.(summary);
    } catch (err) {
      console.error('[plugins] Error al avisar:', err.message);
    }
  }

  async refreshSites(ids) {
    if (!this.inventory) return;
    const server = this.getServer();
    const sites = [];
    for (const site of this.inventory.sites) {
      if (!ids.includes(site.id)) {
        sites.push(site);
        continue;
      }
      const { software: _old, error: _err, ...base } = site;
      sites.push(await this.inspect(server, base));
    }
    this.setInventory(sites, this.inventory.at);
  }

  jobStatus() {
    if (!this.job) return null;
    const { uploadId: _id, ...job } = this.job;
    return { ...job, sites: job.sites.map((s) => ({ ...s })) };
  }

  /* --- estado --- */

  async status() {
    return {
      inventoryAt: this.inventory?.at ?? null,
      refreshing: !!this.refreshing,
      refreshError: this.refreshError,
      sites: this.inventory?.sites.length ?? 0,
      uploadProblem: await this.uploadProblem(),
      maxZipBytes: MAX_ZIP_BYTES,
      job: this.jobStatus(),
    };
  }

  async load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (Number.isFinite(data?.at) && Array.isArray(data.sites)) this.inventory = { at: data.at, sites: data.sites };
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[plugins] No se pudo leer la lista de plugins:', err.message);
    }
  }

  save() {
    if (!this.file || !this.inventory) return this.writing;
    const file = this.file;
    const content = JSON.stringify({ version: 1, ...this.inventory });
    this.writing = this.writing.then(async () => {
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(`${file}.tmp`, content);
        await fs.rename(`${file}.tmp`, file);
      } catch (err) {
        console.error('[plugins] No se pudo guardar la lista de plugins:', err.message);
      }
    });
    return this.writing;
  }
}
