import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import zlib from 'zlib';
import { runPleskCli } from '../services/plesk.js';
import { MAX_ZIP_BYTES, PluginError, PluginManager, UPLOAD_TTL_MS, uploadProblem, zipTopFolders } from '../services/wpPlugins.js';

vi.mock('../services/plesk.js', () => ({ runPleskCli: vi.fn() }));

/** ZIP mínimo (sin comprimir) con esos ficheros */
function makeZip(names) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const name of names) {
    const data = Buffer.from('<?php\n');
    const crc = zlib.crc32(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}

const site = (id, host, plugins, ok = true, themes = []) => ({
  id,
  host,
  url: `https://${host}`,
  name: host,
  version: '6.7',
  ok,
  ...(ok ? {} : { error: 'WP Toolkit: base de datos caída' }),
  software: [
    ...plugins.map(([slug, name, version, status]) => ({ type: 'plugin', slug, name, version, status })),
    ...themes.map(([slug, name, version, status]) => ({ type: 'theme', slug, name, version, status })),
  ],
});

const INVENTORY = [
  site(
    1,
    'efjdev.com',
    [
      ['wp-rocket', 'WP Rocket', '3.21.2', 'inactive'],
      ['rocket-lazy-load', 'Lazy Load by WP Rocket', '2.3', 'active'],
      ['akismet', 'Akismet', '5.3', 'active'],
      ['divi-form-builder', 'Divi Form Builder', '3.0.3', 'active'],
      ['divi-mega-menu/divi-mega-menu', 'Divi Mega Menu', '3.7.0', 'active'],
    ],
    true,
    [
      ['Divi', 'Divi', '4.27.0', 'parent'],
      ['divi-child', 'Divi Child', '1.0', 'active'],
    ],
  ),
  site(9, 'edefrutos2023.xyz', [['wp-rocket', 'WP Rocket', '3.21.2', 'active-network']]),
  site(13, 'roto.es', [], false),
];

let tmpDir;
let managers;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edf-plugins-'));
  managers = [];
  runPleskCli.mockReset();
});

afterEach(async () => {
  for (const m of managers) {
    await m.running;
    await m.writing;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function manager(opts = {}) {
  const m = new PluginManager({
    getServer: () => ({ id: 'principal' }),
    local: true,
    tmpDir,
    mountinfo: path.join(tmpDir, 'no-existe'),
    checkSite: async () => ({ ok: true, code: 200 }),
    ...opts,
  });
  m.setInventory(structuredClone(INVENTORY));
  managers.push(m);
  return m;
}

const upload = (m, names = ['wp-rocket/wp-rocket.php', 'wp-rocket/inc/a.php'], filename = 'wp-rocket_3.24.4.zip') =>
  m.receiveUpload(Readable.from([makeZip(names)]), filename);

describe('zipTopFolders', () => {
  it('lee las carpetas de primer nivel sin descomprimir y no cuenta __MACOSX', async () => {
    const file = path.join(tmpDir, 'a.zip');
    await fs.writeFile(file, makeZip(['wp-rocket/wp-rocket.php', '__MACOSX/wp-rocket/._x', 'readme.txt', 'otro/b.php']));
    expect(await zipTopFolders(file)).toEqual(['otro', 'wp-rocket']);
  });

  it('rechaza lo que no es un ZIP', async () => {
    const file = path.join(tmpDir, 'a.zip');
    await fs.writeFile(file, 'esto no es un zip');
    await expect(zipTopFolders(file)).rejects.toThrow('no es un ZIP válido');
  });
});

describe('uploadProblem', () => {
  it('detecta PrivateTmp en /proc/self/mountinfo', async () => {
    const mountinfo = path.join(tmpDir, 'mountinfo');
    await fs.writeFile(mountinfo, '1 0 8:1 / / rw - ext4 /dev/sda1 rw\n' + `50 1 8:1 /tmp/systemd-private-abc-edf-dashboard.service-x/tmp ${tmpDir} rw - ext4 /dev/sda1 rw\n`);
    expect(await uploadProblem({ tmpDir, mountinfo })).toMatch(/PrivateTmp/);
    await fs.writeFile(mountinfo, '1 0 8:1 / / rw - ext4 /dev/sda1 rw\n');
    expect(await uploadProblem({ tmpDir, mountinfo })).toBeNull();
  });

  it('avisa si no puede escribir en la carpeta', async () => {
    expect(await uploadProblem({ tmpDir: path.join(tmpDir, 'no-existe'), mountinfo: '/no' })).toMatch(/ReadWritePaths/);
  });
});

describe('PluginManager.search', () => {
  it('busca en el slug y en el nombre, sin distinguir mayúsculas, y agrupa por plugin', () => {
    const m = manager();
    const { results, failed } = m.search('ROCKET');
    expect(results.map((r) => r.slug)).toEqual(['wp-rocket', 'rocket-lazy-load']);
    expect(results[0]).toMatchObject({ title: 'WP Rocket' });
    expect(results[0].sites.map((s) => [s.id, s.version, s.status])).toEqual([
      [1, '3.21.2', 'inactive'],
      [9, '3.21.2', 'active-network'],
    ]);
    expect(failed).toEqual(['roto.es']);
    expect(m.search('lazy load').results.map((r) => r.slug)).toEqual(['rocket-lazy-load']);
    expect(m.search('  ').results).toEqual([]);
  });

  it('también busca temas, después de los plugins, y dice de qué tipo es cada uno', () => {
    const m = manager();
    expect(m.search('divi').results.map((r) => [r.type, r.slug])).toEqual([
      ['plugin', 'divi-form-builder'],
      ['plugin', 'divi-mega-menu/divi-mega-menu'],
      ['theme', 'Divi'],
      ['theme', 'divi-child'],
    ]);
    expect(m.search('Divi').results[2].sites).toEqual([{ id: 1, host: 'efjdev.com', url: 'https://efjdev.com', version: '4.27.0', status: 'parent' }]);
  });

  it('sin lista todavía no encuentra nada', () => {
    const m = new PluginManager({ getServer: () => ({}) });
    expect(m.search('rocket')).toEqual({ results: [], failed: [] });
  });
});

describe('PluginManager.receiveUpload', () => {
  it('guarda el ZIP con permisos 644 y devuelve sus carpetas', async () => {
    const m = manager();
    const up = await upload(m);
    expect(up).toMatchObject({ name: 'wp-rocket_3.24.4.zip', folders: ['wp-rocket'] });
    const file = m.uploads.get(up.id).file;
    expect(path.dirname(file)).toBe(tmpDir);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o644);
  });

  it('se niega en un servidor que no es el del panel', async () => {
    const m = manager({ local: false });
    await expect(upload(m)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/servidor donde está instalado el panel/) });
    expect(await fs.readdir(tmpDir)).toEqual([]);
  });

  it('borra lo subido si no es un ZIP o no trae ninguna carpeta', async () => {
    const m = manager();
    await expect(m.receiveUpload(Readable.from([Buffer.from('hola')]), 'x.zip')).rejects.toThrow('no es un ZIP válido');
    await expect(upload(m, ['suelto.php'])).rejects.toThrow('ninguna carpeta');
    expect(await fs.readdir(tmpDir)).toEqual([]);
  });

  it('corta los ZIP demasiado grandes', async () => {
    const m = manager();
    const big = Readable.from((function* () {
      const chunk = Buffer.alloc(1024 * 1024);
      for (let i = 0; i <= MAX_ZIP_BYTES / chunk.length; i++) yield chunk;
    })());
    await expect(m.receiveUpload(big, 'grande.zip')).rejects.toMatchObject({ status: 413 });
    expect(await fs.readdir(tmpDir)).toEqual([]);
  });

  it('borra los ZIP caducados, también los de un arranque anterior', async () => {
    const m = manager();
    const old = path.join(tmpDir, 'edf-plugin-viejo.zip');
    const ajeno = path.join(tmpDir, 'otra-cosa.zip');
    await fs.writeFile(old, 'x');
    await fs.writeFile(ajeno, 'x');
    const past = new Date(Date.now() - UPLOAD_TTL_MS - 1000);
    await fs.utimes(old, past, past);
    await fs.utimes(ajeno, past, past);
    const up = await upload(m);
    m.uploads.get(up.id).at = Date.now() - UPLOAD_TTL_MS - 1;
    await m.purgeUploads();
    expect(await fs.readdir(tmpDir)).toEqual(['otra-cosa.zip']);
    expect(m.uploads.size).toBe(0);
  });
});

/** WP-CLI simulado: instalación 9 es multisitio; `plugin install` deja la versión 3.24.4 */
function fakeWpCli({ failInstall = [] } = {}) {
  const state = { 1: { version: '3.21.2', status: 'inactive' }, 9: { version: '3.21.2', status: 'active-network' } };
  const calls = [];
  runPleskCli.mockImplementation(async (_server, _cmd, params) => {
    const args = params.slice(2);
    if (args[0] !== '--wp-cli') return { code: 1, stdout: '', stderr: 'no simulado' };
    const id = Number(args[2]);
    const wp = args.slice(4);
    calls.push([id, ...wp]);
    if (wp[0] === 'core') return id === 9 ? { code: 0, stdout: '' } : { code: 1, stdout: '', stderr: '' };
    if (wp[0] === 'plugin' && wp[1] === 'install') {
      if (failInstall.includes(id)) return { code: 1, stdout: '', stderr: 'Error: No se pudo copiar los ficheros.' };
      state[id].version = '3.24.4';
      if (wp.includes('--activate')) state[id].status = 'active';
      if (wp.includes('--activate-network')) state[id].status = 'active-network';
      return { code: 0, stdout: 'Success: Installed 1 of 1 plugins.' };
    }
    if (wp[0] === 'plugin' && wp[1] === 'get') return { code: 0, stdout: `PHP Notice: x\n${JSON.stringify(state[id])}\n` };
    if (wp[0] === 'plugin' && wp[1] === 'list') {
      const s = state[id];
      return { code: 0, stdout: JSON.stringify([{ name: 'wp-rocket', title: 'WP Rocket', status: s.status, version: s.version }]) };
    }
    if (wp[0] === 'theme') return { code: 0, stdout: '[]' };
    return { code: 1, stdout: '', stderr: 'no simulado' };
  });
  return calls;
}

describe('PluginManager.startUpdate', () => {
  const request = (up, extra = {}) => ({ uploadId: up.id, slug: 'wp-rocket', siteIds: [1, 9], activate: 'all', confirm: 'wp-rocket', ...extra });

  it('valida la petición antes de tocar nada', async () => {
    fakeWpCli();
    const m = manager();
    const up = await upload(m);
    expect(() => m.startUpdate(request(up, { confirm: 'wp-rock' }))).toThrow('escribe exactamente «wp-rocket»');
    expect(() => m.startUpdate(request(up, { slug: '../etc', confirm: '../etc' }))).toThrow('Plugin no válido');
    expect(() => m.startUpdate(request(up, { activate: 'quizá' }))).toThrow('activación');
    expect(() => m.startUpdate(request(up, { siteIds: [] }))).toThrow('al menos una web');
    expect(() => m.startUpdate(request(up, { siteIds: [1, 13] }))).toThrow('no tiene ese plugin');
    expect(() => m.startUpdate(request(up, { slug: 'akismet', confirm: 'akismet', siteIds: [1] }))).toThrow('no está la carpeta «akismet»');
    expect(() => m.startUpdate(request({ id: 'otro' }))).toThrow(PluginError);
    expect(runPleskCli).not.toHaveBeenCalled();
  });

  it('actualiza y activa en cada web (en la multisitio, en toda la red), borra el ZIP y vuelve a leer las webs', async () => {
    const calls = fakeWpCli();
    const onJobDone = vi.fn();
    const m = manager({ onJobDone });
    const up = await upload(m);
    const file = m.uploads.get(up.id).file;
    const job = m.startUpdate(request(up));
    expect(job).toMatchObject({ slug: 'wp-rocket', zipName: 'wp-rocket_3.24.4.zip', finishedAt: null });
    expect(job).not.toHaveProperty('uploadId');
    expect(() => m.startUpdate(request(up))).toThrow('Ya hay una actualización en marcha');
    await m.running;

    expect(calls.filter((c) => c[2] === 'install')).toEqual([
      [1, 'plugin', 'install', file, '--force', '--activate'],
      [9, 'plugin', 'install', file, '--force', '--activate-network'],
    ]);
    const done = m.jobStatus();
    expect(done.finishedAt).toEqual(expect.any(Number));
    expect(done.sites.map((s) => [s.host, s.state, s.before, s.after, s.statusAfter, s.http])).toEqual([
      ['efjdev.com', 'ok', '3.21.2', '3.24.4', 'active', 200],
      ['edefrutos2023.xyz', 'ok', '3.21.2', '3.24.4', 'active-network', 200],
    ]);
    expect(onJobDone).toHaveBeenCalledWith(expect.objectContaining({ slug: 'wp-rocket', finishedAt: expect.any(Number) }));
    await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(m.uploads.size).toBe(0);
    // La lista ya tiene la versión nueva; la web que no se tocó sigue igual
    expect(m.search('rocket').results.find((r) => r.slug === 'wp-rocket').sites.map((s) => s.version)).toEqual(['3.24.4', '3.24.4']);
    expect(m.search('roto').failed).toEqual(['roto.es']);
  });

  it('«Respetar el estado» no activa nada; un fallo o una web que no responde no paran las demás', async () => {
    const calls = fakeWpCli({ failInstall: [1] });
    const m = manager({ checkSite: async () => ({ ok: false, code: 500 }) });
    const up = await upload(m);
    m.startUpdate(request(up, { activate: 'keep' }));
    await m.running;
    expect(calls.filter((c) => c[2] === 'install').map((c) => c.slice(4))).toEqual([['--force'], ['--force']]);
    expect(calls.some((c) => c[1] === 'core')).toBe(false);
    const [a, b] = m.jobStatus().sites;
    expect(a).toMatchObject({ state: 'error', message: 'WP Toolkit: Error: No se pudo copiar los ficheros.' });
    expect(b).toMatchObject({ state: 'warning', after: '3.24.4', http: 500, message: expect.stringContaining('HTTP 500') });
  });

  it('solo actualiza las webs elegidas', async () => {
    const calls = fakeWpCli();
    const m = manager();
    const up = await upload(m);
    m.startUpdate(request(up, { siteIds: [9] }));
    await m.running;
    expect(calls.filter((c) => c[2] === 'install').map((c) => c[0])).toEqual([9]);
  });
});

describe('PluginManager.startUpdate con un tema', () => {
  const divi = (up, extra = {}) => ({ type: 'theme', uploadId: up.id, slug: 'Divi', siteIds: [1], activate: 'keep', confirm: 'Divi', ...extra });

  it('instala el tema con `wp theme install --force` sin activarlo nunca', async () => {
    const calls = [];
    runPleskCli.mockImplementation(async (_server, _cmd, params) => {
      const wp = params.slice(6);
      calls.push(wp);
      if (wp[0] === 'theme' && wp[1] === 'install') return { code: 0, stdout: 'Success: Installed 1 of 1 themes.' };
      if (wp[0] === 'theme' && wp[1] === 'get') return { code: 0, stdout: '{"version":"4.27.4","status":"parent"}' };
      return { code: 0, stdout: '[]' };
    });
    const onJobDone = vi.fn();
    const m = manager({ onJobDone });
    const up = await upload(m, ['Divi/style.css', 'Divi/functions.php'], 'Divi.zip');
    const file = m.uploads.get(up.id).file;
    expect(() => m.startUpdate(divi(up, { activate: 'all' }))).toThrow('Un tema no se activa desde aquí');
    expect(() => m.startUpdate(divi(up, { type: 'plugin' }))).toThrow('no tiene ese plugin');
    expect(() => m.startUpdate(divi(up, { type: 'core' }))).toThrow('Tipo no válido');
    expect(() => m.startUpdate(divi(up, { slug: 'divi-child', confirm: 'divi-child' }))).toThrow('otro tema');
    const job = m.startUpdate(divi(up));
    expect(job).toMatchObject({ type: 'theme', slug: 'Divi' });
    await m.running;
    expect(calls.filter((c) => c[1] === 'install')).toEqual([['theme', 'install', file, '--force']]);
    expect(calls.some((c) => c[0] === 'core' || c.includes('--activate'))).toBe(false);
    expect(m.jobStatus().sites[0]).toMatchObject({ state: 'ok', before: '4.27.0', after: '4.27.4', statusAfter: 'parent' });
    expect(onJobDone).toHaveBeenCalledWith(expect.objectContaining({ type: 'theme', slug: 'Divi' }));
  });
});

describe('PluginManager.startUpdate con un plugin en una carpeta doble', () => {
  const nested = 'divi-mega-menu/divi-mega-menu';
  const request = (up, extra = {}) => ({ uploadId: up.id, slug: nested, siteIds: [1], activate: 'keep', confirm: nested, ...extra });

  /** Antes, plugins/divi-mega-menu/divi-mega-menu/…; el ZIP lo deja en plugins/divi-mega-menu/ (sin activar) */
  function fakeNested({ activateFails = false } = {}) {
    const plugins = new Map([[nested, { version: '3.7.0', status: 'active' }]]);
    const calls = [];
    runPleskCli.mockImplementation(async (_server, _cmd, params) => {
      const wp = params.slice(6);
      calls.push(wp);
      if (wp[0] === 'core') return { code: 1, stdout: '' };
      if (wp[1] === 'install') {
        plugins.clear();
        plugins.set('divi-mega-menu', { version: '3.8.1', status: wp.includes('--activate') ? 'active' : 'inactive' });
        return { code: 0, stdout: 'Success' };
      }
      if (wp[1] === 'activate') {
        if (activateFails) return { code: 1, stdout: '', stderr: 'Error: Plugin could not be activated.' };
        plugins.get(wp[2]).status = 'active';
        return { code: 0, stdout: 'Success' };
      }
      if (wp[1] === 'get') return plugins.has(wp[2]) ? { code: 0, stdout: JSON.stringify(plugins.get(wp[2])) } : { code: 1, stdout: '', stderr: 'Error: The plugin could not be found.' };
      return { code: 0, stdout: '[]' };
    });
    return calls;
  }

  const zipOf = (m) => upload(m, ['divi-mega-menu/divi-mega-menu.php'], 'divi-mega-menu.zip');

  it('comprueba la carpeta de fuera en el ZIP y no acepta carpetas dobles en temas ni rutas raras', async () => {
    fakeNested();
    const m = manager();
    const otro = await upload(m, ['otro/otro.php'], 'otro.zip');
    expect(() => m.startUpdate(request(otro))).toThrow('no está la carpeta «divi-mega-menu»');
    const up = await zipOf(m);
    expect(() => m.startUpdate(request(up, { slug: '../x', confirm: '../x' }))).toThrow('Plugin no válido');
    expect(() => m.startUpdate(request(up, { slug: 'a//b', confirm: 'a//b' }))).toThrow('Plugin no válido');
    expect(() => m.startUpdate(request(up, { type: 'theme', slug: 'Divi/Divi', confirm: 'Divi/Divi' }))).toThrow('Tema no válido');
  });

  it('corrige la carpeta y vuelve a activar el plugin donde estaba activo', async () => {
    const calls = fakeNested();
    const m = manager();
    const up = await zipOf(m);
    m.startUpdate(request(up));
    await m.running;
    expect(calls.filter((c) => c[1] === 'install' || c[1] === 'activate').map((c) => c.slice(0, 3))).toEqual([
      ['plugin', 'install', expect.any(String)],
      ['plugin', 'activate', 'divi-mega-menu'],
    ]);
    expect(m.jobStatus().sites[0]).toMatchObject({
      state: 'ok',
      before: '3.7.0',
      after: '3.8.1',
      statusAfter: 'active',
      fixedSlug: 'divi-mega-menu',
      message: 'Carpeta doble corregida: ahora es «divi-mega-menu»',
    });
  });

  it('si no se puede activar el nuevo, lo marca para revisar', async () => {
    fakeNested({ activateFails: true });
    const m = manager();
    m.startUpdate(request(await zipOf(m)));
    await m.running;
    expect(m.jobStatus().sites[0]).toMatchObject({ state: 'error', message: 'WP Toolkit: Error: Plugin could not be activated.' });
  });

  it('con «Activarlo en todas» lo activa al instalar, sin un paso aparte', async () => {
    const calls = fakeNested();
    const m = manager();
    m.startUpdate(request(await zipOf(m), { activate: 'all' }));
    await m.running;
    expect(calls.some((c) => c[1] === 'activate')).toBe(false);
    expect(m.jobStatus().sites[0]).toMatchObject({ state: 'ok', statusAfter: 'active', fixedSlug: 'divi-mega-menu' });
  });
});

describe('PluginManager: lista y estado', () => {
  it('«Actualizar lista» lee todas las webs una sola vez aunque se pulse dos veces, y guarda el resultado', async () => {
    let resolve;
    const fetchAll = vi.fn(() => new Promise((r) => (resolve = r)));
    const file = path.join(tmpDir, 'data', 'wordpress-inventory.json');
    const m = new PluginManager({ getServer: () => ({}), fetchAll, file, tmpDir, mountinfo: '/no', local: true });
    managers.push(m);
    const p = m.refresh();
    expect(m.refresh()).toBe(p);
    expect((await m.status()).refreshing).toBe(true);
    resolve(INVENTORY);
    await p;
    await m.writing;
    expect(fetchAll).toHaveBeenCalledTimes(1);
    const again = new PluginManager({ getServer: () => ({}), file });
    await again.load();
    expect(again.search('akismet').results).toHaveLength(1);
    expect(await m.status()).toMatchObject({ refreshing: false, refreshError: null, sites: 3, uploadProblem: null, job: null });
  });

  it('si falla la lectura, lo dice y conserva la lista anterior', async () => {
    const m = manager({ fetchAll: async () => { throw new Error('WP Toolkit: no responde'); } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await m.refresh();
    expect((await m.status()).refreshError).toMatchObject({ message: 'WP Toolkit: no responde' });
    expect(m.search('akismet').results).toHaveLength(1);
  });
});
