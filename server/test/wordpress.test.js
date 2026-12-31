import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { runPleskCli } from '../services/plesk.js';
import {
  MANUAL_SCAN_COOLDOWN_MS,
  VulnFeed,
  WordPressScanner,
  compareVersions,
  fetchInventory,
  forEachFeedRecord,
  inRange,
  matchInventory,
  parseInstallations,
  parseWpCliList,
  pendingUpdates,
  resetWpCliSupport,
} from '../services/wordpress.js';
import { AlertTracker, evaluateWordPress, evaluateWordPressSites, formatAlertMessage, formatUpdates, getAlertSettings } from '../services/alerts.js';
import { AlertMonitor } from '../services/alertMonitor.js';

vi.mock('../services/plesk.js', () => ({ runPleskCli: vi.fn() }));

const NOW = Date.parse('2026-12-22T10:00:00Z');

const range = (from, to, fromInc = true, toInc = true) => ({ from_version: from, from_inclusive: fromInc, to_version: to, to_inclusive: toInc });

/** Registro con el formato de la base de Wordfence (v3, Production) */
const record = ({ id, title, type = 'plugin', slug, ranges, patched = [], rating = 'High', score = 7.5, informational = false }) => ({
  id,
  title,
  software: [
    {
      type,
      name: slug,
      slug,
      affected_versions: Object.fromEntries(ranges.map((r) => [`${r.from_version} - ${r.to_version}`, r])),
      patched: patched.length > 0,
      patched_versions: patched,
      remediation: 'Update',
    },
  ],
  informational,
  description: 'Texto con "comillas", llaves { } y corchetes [ ] dentro de una cadena \\ y escapes',
  references: [`https://www.wordfence.com/threat-intel/vulnerabilities/id/${id}`],
  cvss: rating ? { vector: 'CVSS:3.1/…', score, rating } : null,
  cve: `CVE-2026-${id}`,
  published: '2026-11-23 00:00:00',
});

const FEED = {
  a1: record({ id: 'a1', title: 'WP Rocket < 3.24.2 - Remote Code Execution', slug: 'wp-rocket', ranges: [range('*', '3.24.2', true, false)], patched: ['3.24.2'], rating: 'Critical', score: 9.8 }),
  a2: record({ id: 'a2', title: 'WP Rocket <= 3.24.3 - XSS', slug: 'wp-rocket', ranges: [range('*', '3.24.3')], patched: ['3.24.4'], rating: 'Medium', score: 6.1 }),
  a3: record({ id: 'a3', title: 'ARMember <= 7.8 - SQL Injection', slug: 'armember', ranges: [range('*', '7.8')], patched: ['7.9.1'], rating: 'High', score: 8.1 }),
  a4: record({ id: 'a4', title: 'Abandonado - todas las versiones', slug: 'abandonado', ranges: [range('*', '*')], rating: 'High', score: 7.2 }),
  a5: record({ id: 'a5', title: 'Informativo', slug: 'wp-rocket', ranges: [range('*', '*')], informational: true }),
  a6: record({ id: 'a6', title: 'Otro plugin', slug: 'no-instalado', ranges: [range('*', '*')] }),
  a7: record({ id: 'a7', title: 'Tema viejo', type: 'theme', slug: 'astra', ranges: [range('1.0', '2.0')], patched: ['2.0.1'] }),
};

/** El JSON de la base partido en trozos pequeños, como llega por la red */
async function* chunked(text, size = 7) {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
}

const feedOf = (data = FEED) => vi.fn(() => chunked(JSON.stringify(data, null, 2)));

describe('compareVersions e inRange', () => {
  it('ordena versiones como WordPress', () => {
    expect(compareVersions('3.21.2', '3.24.2')).toBe(-1);
    expect(compareVersions('3.24.10', '3.24.2')).toBe(1);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0-beta', '1.0')).toBe(-1);
    expect(compareVersions('1.0.1', '1.0-beta')).toBe(1);
    expect(compareVersions('v2.0', '2.0')).toBe(0);
  });

  it('respeta los límites abiertos, cerrados y sin límite (*)', () => {
    expect(inRange('3.24.1', range('*', '3.24.2', true, false))).toBe(true);
    expect(inRange('3.24.2', range('*', '3.24.2', true, false))).toBe(false);
    expect(inRange('3.24.2', range('*', '3.24.2'))).toBe(true);
    expect(inRange('0.9', range('1.0', '2.0'))).toBe(false);
    expect(inRange('1.0', range('1.0', '2.0', false))).toBe(false);
    expect(inRange('99', range('*', '*'))).toBe(true);
    expect(inRange('1.0', {})).toBe(false);
  });
});

describe('forEachFeedRecord', () => {
  it('separa los registros aunque lleguen partidos y con llaves dentro de las cadenas', async () => {
    const ids = [];
    await forEachFeedRecord(chunked(JSON.stringify(FEED), 3), (r) => ids.push(r.id));
    expect(ids).toEqual(Object.keys(FEED));
  });

  it('falla si la base llega cortada', async () => {
    const text = JSON.stringify(FEED);
    await expect(forEachFeedRecord(chunked(text.slice(0, text.length / 2)), () => {})).rejects.toThrow(/incompleta/);
  });
});

describe('VulnFeed', () => {
  it('sin clave no está configurada', async () => {
    vi.stubEnv('WORDFENCE_API_KEY', '');
    const feed = new VulnFeed();
    expect(feed.configured).toBe(false);
    await expect(feed.lookup(new Set())).rejects.toThrow(/WORDFENCE_API_KEY/);
    vi.unstubAllEnvs();
  });

  it('guarda solo lo instalado, sin los informativos, y reutiliza la descarga', async () => {
    let now = NOW;
    const fetchChunks = feedOf();
    const feed = new VulnFeed({ apiKey: 'CLAVE', fetchChunks, now: () => now });
    const index = await feed.lookup(new Set(['plugin:wp-rocket', 'plugin:armember']));
    expect(fetchChunks).toHaveBeenCalledWith('CLAVE');
    expect([...index.keys()].sort()).toEqual(['plugin:armember', 'plugin:wp-rocket']);
    expect(index.get('plugin:wp-rocket').map((v) => v.id)).toEqual(['a1', 'a2']);
    expect(index.get('plugin:wp-rocket')[0]).toMatchObject({ rating: 'Critical', score: 9.8, cve: 'CVE-2026-a1', patchedVersions: ['3.24.2'] });

    await feed.lookup(new Set(['plugin:wp-rocket']));
    expect(fetchChunks).toHaveBeenCalledTimes(1);
    // Un programa nuevo obliga a descargar otra vez, sin perder lo anterior
    await feed.lookup(new Set(['theme:astra']));
    expect(fetchChunks).toHaveBeenCalledTimes(2);
    expect(feed.index.has('plugin:armember')).toBe(true);
    now += 7 * 60 * 60 * 1000;
    await feed.lookup(new Set(['plugin:wp-rocket']));
    expect(fetchChunks).toHaveBeenCalledTimes(3);
  });

  it('dos consultas a la vez descargan una sola vez', async () => {
    const fetchChunks = feedOf();
    const feed = new VulnFeed({ apiKey: 'CLAVE', fetchChunks });
    await Promise.all([feed.lookup(new Set(['plugin:wp-rocket'])), feed.lookup(new Set(['plugin:wp-rocket']))]);
    expect(fetchChunks).toHaveBeenCalledTimes(1);
  });
});

const LIST_OUTPUT = `ID  Domain ID  Path       Owner  State    Infected  URL                         Name          Version
-----------------------------------------------------------------------------------------------
9   11         /httpdocs  1      Working  false     https://edefrutos2023.xyz   EDF Network   7.2
12  14         /blog      1      Working  false     https://ejemplo.es/blog/    Blog          6.9.1
13  15         /httpdocs  1      Broken   false     https://roto.es             Roto          N/A
`;

describe('inventario con WP Toolkit', () => {
  beforeEach(() => {
    runPleskCli.mockReset();
  });

  it('lee la tabla de --list', () => {
    expect(parseInstallations(LIST_OUTPUT)).toEqual([
      { id: 9, url: 'https://edefrutos2023.xyz', host: 'edefrutos2023.xyz', name: 'EDF Network', version: '7.2' },
      { id: 12, url: 'https://ejemplo.es/blog/', host: 'ejemplo.es/blog', name: 'Blog', version: '6.9.1' },
      { id: 13, url: 'https://roto.es', host: 'roto.es', name: 'Roto', version: null },
    ]);
  });

  it('toma el JSON de WP-CLI aunque PHP escriba avisos antes', () => {
    const out = '[deprecated] PHP Notice: algo\nWarning: otra cosa\n[{"name":"wp-rocket","title":"WP Rocket","status":"inactive","version":"3.21.2"}]\n';
    expect(parseWpCliList(out)).toEqual([{ name: 'wp-rocket', title: 'WP Rocket', status: 'inactive', version: '3.21.2' }]);
    expect(() => parseWpCliList('Error: no es un WordPress')).toThrow(/WP-CLI/);
  });

  it('pide a WP Toolkit la lista y, de cada instalación, plugins y temas sin ejecutarlos', async () => {
    const server = { id: 'principal', url: 'https://plesk.test:8443', apiKey: 'K' };
    runPleskCli.mockImplementation(async (_s, command, params) => {
      expect(command).toBe('extension');
      if (params.includes('--list')) return { code: 0, stdout: LIST_OUTPUT, stderr: '' };
      const id = params[params.indexOf('-instance-id') + 1];
      const what = params[params.indexOf('--') + 1];
      if (what === 'transient') {
        // Se lee lo guardado: nada de forzar otra comprobación
        expect(params.slice(params.indexOf('--') + 1)).toEqual(['transient', 'get', expect.any(String), '--network', '--format=json', '--skip-plugins', '--skip-themes']);
        // La web 13 no tiene nada guardado
        if (id === '13') return { code: 0, stdout: '', stderr: 'Warning: Transient is not set.' };
        const saved = params.includes('update_core')
          ? { updates: [{ response: 'upgrade', version: '7.2.1' }, { response: 'autoupdate', version: '7.2.2' }, { response: 'latest', version: '7.3' }], last_checked: 1 }
          : { last_checked: 1798000000, response: {} };
        return { code: 0, stdout: `PHP Notice: algo\n${JSON.stringify(saved)}\n`, stderr: '' };
      }
      expect(params).toEqual(
        expect.arrayContaining(['--skip-plugins', '--skip-themes', '--skip-update-check', '--format=json', '--fields=name,title,status,version,update,update_version']),
      );
      if (id === '12') return { code: 1, stdout: '', stderr: 'Error: Error establishing a database connection' };
      const list =
        what === 'plugin'
          ? [{ name: 'wp-rocket', title: 'WP Rocket', status: 'inactive', version: '3.21.2', update: 'available', update_version: '3.24.4' }]
          : [{ name: 'astra', title: 'Astra', status: 'active', version: '4.0', update: 'none', update_version: '' }];
      return { code: 0, stdout: JSON.stringify(list), stderr: '' };
    });
    const sites = await fetchInventory(server);
    expect(runPleskCli.mock.calls[0]).toEqual([server, 'extension', ['--call', 'wp-toolkit', '--list'], { timeout: 120000 }]);
    expect(sites.map((s) => [s.id, s.ok])).toEqual([
      [9, true],
      [12, false],
      [13, true],
    ]);
    expect(sites[0].software).toEqual([
      { type: 'core', slug: 'wordpress', name: 'WordPress', version: '7.2', status: 'active', update: 'available', updateVersion: '7.2.2' },
      { type: 'plugin', slug: 'wp-rocket', name: 'WP Rocket', version: '3.21.2', status: 'inactive', update: 'available', updateVersion: '3.24.4' },
      { type: 'theme', slug: 'astra', name: 'Astra', version: '4.0', status: 'active' },
    ]);
    expect(sites[1].error).toBe('WP Toolkit: Error: Error establishing a database connection');
    expect(sites.map((s) => s.updatesCheckedAt)).toEqual([1798000000000, undefined, null]);
    // Sin versión de WordPress conocida no se añade el núcleo
    expect(sites[2].software.some((s) => s.type === 'core')).toBe(false);
  });

  it('con un WP-CLI que no conoce --skip-update-check, repite la lista sin él', async () => {
    resetWpCliSupport();
    const seen = [];
    runPleskCli.mockImplementation(async (_s, _c, params) => {
      if (params.includes('--list')) return { code: 0, stdout: LIST_OUTPUT.split('\n').slice(0, 4).join('\n'), stderr: '' };
      seen.push(params.includes('--skip-update-check'));
      if (params.includes('--skip-update-check')) return { code: 1, stdout: '', stderr: 'Error: Parameter errors:\n unknown --skip-update-check parameter' };
      return { code: 0, stdout: '[]', stderr: '' };
    });
    const sites = await fetchInventory({});
    expect(sites.every((s) => s.ok)).toBe(true);
    // Lo intenta una vez y, desde entonces, ya no lo pide
    expect(seen[0]).toBe(true);
    expect(seen.slice(1).every((v) => v === false)).toBe(true);
    resetWpCliSupport();
  });

  it('si no se puede leer la última comprobación, la web sigue siendo válida', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    runPleskCli.mockImplementation(async (_s, _c, params) => {
      if (params.includes('--list')) return { code: 0, stdout: LIST_OUTPUT, stderr: '' };
      if (params.includes('transient')) return { code: 1, stdout: '', stderr: 'Error: no' };
      return { code: 0, stdout: '[]', stderr: '' };
    });
    const sites = await fetchInventory({});
    expect(sites.every((s) => s.ok && s.updatesCheckedAt === undefined)).toBe(true);
    vi.restoreAllMocks();
  });

  it('si --list falla, falla todo el inventario', async () => {
    runPleskCli.mockResolvedValue({ code: 1, stdout: '', stderr: 'Unknown extension wp-toolkit' });
    await expect(fetchInventory({})).rejects.toThrow('WP Toolkit: Unknown extension wp-toolkit');
  });
});

const SITES = [
  {
    id: 9,
    url: 'https://edefrutos2023.xyz',
    host: 'edefrutos2023.xyz',
    name: 'EDF Network',
    version: '7.2',
    ok: true,
    software: [
      { type: 'core', slug: 'wordpress', name: 'WordPress', version: '7.2', status: 'active' },
      { type: 'plugin', slug: 'wp-rocket', name: 'WP Rocket', version: '3.21.2', status: 'inactive', update: 'available', updateVersion: '3.24.4' },
      { type: 'plugin', slug: 'ARMember', name: 'ARMember', version: '7.8', status: 'active', update: 'unavailable', updateVersion: '8.0' },
      { type: 'plugin', slug: 'abandonado', name: 'Abandonado', version: '1.0', status: 'active' },
      { type: 'plugin', slug: 'sin-version', name: 'Sin versión', version: null, status: 'active' },
      { type: 'theme', slug: 'astra', name: 'Astra', version: '4.0', status: 'active', update: 'available', updateVersion: '4.1' },
    ],
  },
  { id: 12, url: 'https://ejemplo.es', host: 'ejemplo.es', name: 'Blog', version: '6.9', ok: false, error: 'sin base de datos', software: [] },
];

describe('matchInventory', () => {
  it('da los programas vulnerables, ordenados por gravedad, con la versión que lo corrige', async () => {
    const feed = new VulnFeed({ apiKey: 'K', fetchChunks: feedOf() });
    const index = await feed.lookup(new Set(['plugin:wp-rocket', 'plugin:armember', 'plugin:abandonado', 'theme:astra', 'core:wordpress']));
    const [site, broken] = matchInventory(SITES, index);
    expect(site.software).toBeUndefined();
    expect(site.checked).toBe(6);
    expect(site.items.map((i) => [i.slug, i.fixedIn, i.unpatched, i.vulns.map((v) => v.id)])).toEqual([
      ['wp-rocket', '3.24.4', false, ['a1', 'a2']],
      ['ARMember', '7.9.1', false, ['a3']],
      ['abandonado', null, true, ['a4']],
    ]);
    expect(site.items[0].vulns[0]).toEqual({
      id: 'a1',
      title: 'WP Rocket < 3.24.2 - Remote Code Execution',
      rating: 'Critical',
      score: 9.8,
      cve: 'CVE-2026-a1',
      link: 'https://www.wordfence.com/threat-intel/vulnerabilities/id/a1',
      published: '2026-11-23 00:00:00',
    });
    expect(broken).toMatchObject({ id: 12, ok: false, error: 'sin base de datos', items: [], checked: 0, updates: [] });
  });

  it('da también las actualizaciones pendientes de cada web, primero las de lo activo', async () => {
    const [site] = matchInventory(SITES, new Map());
    expect(site.items).toEqual([]);
    expect(site.updates).toEqual([
      { type: 'plugin', slug: 'ARMember', name: 'ARMember', version: '7.8', updateVersion: '8.0', status: 'active', available: false },
      { type: 'theme', slug: 'astra', name: 'Astra', version: '4.0', updateVersion: '4.1', status: 'active', available: true },
      { type: 'plugin', slug: 'wp-rocket', name: 'WP Rocket', version: '3.21.2', updateVersion: '3.24.4', status: 'inactive', available: true },
    ]);
  });
});

describe('pendingUpdates', () => {
  it('sin el campo update (listas guardadas antes) no hay nada pendiente', () => {
    expect(pendingUpdates([{ type: 'plugin', slug: 'a', name: 'A', version: '1', status: 'active' }])).toEqual([]);
  });
});

describe('WordPressScanner', () => {
  let dir;
  let created;
  beforeEach(async () => {
    created = [];
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-scan-'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    for (const scanner of created) {
      scanner.stop();
      await scanner.inflight;
      await scanner.writing;
    }
    vi.restoreAllMocks();
    vi.useRealTimers();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const make = (over = {}) => {
    const scanner = new WordPressScanner({
      fetchInventory: vi.fn().mockResolvedValue(SITES),
      feed: new VulnFeed({ apiKey: 'K', fetchChunks: feedOf() }),
      file: path.join(dir, 'wordpress.json'),
      now: () => NOW,
      ...over,
    });
    created.push(scanner);
    return scanner;
  };

  it('comprueba, avisa a quien escucha y guarda el resultado para después de un reinicio', async () => {
    const scanner = make();
    const listener = vi.fn();
    scanner.onScan(listener);
    const result = await scanner.scan();
    expect(result.ok).toBe(true);
    expect(listener).toHaveBeenCalledWith(result);
    expect(scanner.status()).toMatchObject({ configured: true, scanning: false, lastScanAt: NOW, error: null });
    await scanner.writing;

    const again = make({ fetchInventory: vi.fn() });
    await again.load();
    expect(again.status().sites).toEqual(result.sites);
    expect(again.status().lastScanAt).toBe(NOW);
  });

  it('un fallo conserva el último resultado y se muestra como error', async () => {
    let now = NOW;
    const inventory = vi.fn().mockResolvedValueOnce(SITES).mockRejectedValueOnce(new Error('Plesk no responde'));
    const scanner = make({ fetchInventory: inventory, now: () => now });
    await scanner.scan();
    now += 1000;
    const listener = vi.fn();
    scanner.onScan(listener);
    const failed = await scanner.scan();
    expect(failed).toEqual({ ok: false, at: now, error: 'Plesk no responde' });
    expect(listener).toHaveBeenCalledWith(failed);
    expect(scanner.status()).toMatchObject({ lastScanAt: NOW, error: { at: now, message: 'Plesk no responde' } });
    expect(scanner.status().sites).toHaveLength(2);
  });

  it('si solo falla Wordfence, actualiza lo demás y conserva las vulnerabilidades', async () => {
    let now = NOW;
    let down = false;
    const chunks = feedOf();
    const feed = new VulnFeed({
      apiKey: 'K',
      cacheMs: 0,
      fetchChunks: (key) => {
        if (down) throw new Error('Wordfence respondió 503');
        return chunks(key);
      },
    });
    const later = [{ ...SITES[0], software: SITES[0].software.map((s) => (s.slug === 'astra' ? { ...s, updateVersion: '4.2' } : s)) }, SITES[1]];
    const inventory = vi.fn().mockResolvedValueOnce(SITES).mockResolvedValueOnce(later);
    const scanner = make({ fetchInventory: inventory, feed, now: () => now });
    const first = await scanner.scan();
    now += 1000;
    down = true;
    const second = await scanner.scan();
    expect(second).toMatchObject({ ok: false, error: 'Wordfence respondió 503' });
    const status = scanner.status();
    expect(status).toMatchObject({ lastScanAt: NOW, updatesAt: now, error: { at: now } });
    expect(status.sites[0].items).toEqual(first.sites[0].items);
    expect(status.sites[0].updates.find((u) => u.slug === 'astra').updateVersion).toBe('4.2');

    // Si nunca se pudo comparar, no se guarda: parecería que no hay vulnerabilidades
    const fresh = make({ feed, file: null });
    expect((await fresh.scan()).sites).toHaveLength(2);
    expect(fresh.status()).toMatchObject({ lastScanAt: null, sites: null });
  });

  it('sin clave no arranca', async () => {
    const scanner = make({ feed: new VulnFeed({ apiKey: '' }) });
    expect(await scanner.start()).toBe(false);
    expect(scanner.status()).toMatchObject({ configured: false, nextScanAt: null });
  });

  it('tras un reinicio respeta el intervalo desde la última comprobación', async () => {
    vi.useFakeTimers({ now: NOW });
    const first = make({ now: () => Date.now() });
    await first.scan();
    await first.writing;
    const scanner = make({ now: () => Date.now() });
    expect(await scanner.start()).toBe(true);
    expect(scanner.status().nextScanAt).toBe(NOW + 12 * 60 * 60 * 1000);
    scanner.stop();

    const fresh = make({ now: () => Date.now(), file: null });
    await fresh.start();
    expect(fresh.status().nextScanAt).toBe(NOW + 10 * 60 * 1000);
    fresh.stop();
  });

  it('la comprobación manual espera un minuto entre pulsaciones', async () => {
    let now = NOW;
    const scanner = make({ now: () => now });
    expect(scanner.requestScan()).toEqual({ started: true });
    expect(scanner.requestScan()).toEqual({ started: false });
    await scanner.inflight;
    expect(scanner.requestScan()).toEqual({ started: false, retryInMs: MANUAL_SCAN_COOLDOWN_MS });
    now += MANUAL_SCAN_COOLDOWN_MS;
    expect(scanner.requestScan()).toEqual({ started: true });
    await scanner.inflight;
    scanner.stop();
  });
});

describe('evaluateWordPress', () => {
  const scanned = async () => {
    const scanner = new WordPressScanner({ fetchInventory: async () => SITES, feed: new VulnFeed({ apiKey: 'K', fetchChunks: feedOf() }) });
    return scanner.scan();
  };

  it('avisa de los fallos críticos y altos, no de los medios', async () => {
    const { conditions, keep } = evaluateWordPress(await scanned());
    expect(conditions).toEqual([
      {
        key: 'wp:9:plugin:wp-rocket',
        severity: 'critical',
        title: 'Vulnerable en edefrutos2023.xyz: WP Rocket 3.21.2',
        detail: 'plugin desactivado · WP Rocket < 3.24.2 - Remote Code Execution (crítica 9,8) · actualiza a 3.24.4',
      },
      {
        key: 'wp:9:plugin:ARMember',
        severity: 'warning',
        title: 'Vulnerable en edefrutos2023.xyz: ARMember 7.8',
        detail: 'plugin · ARMember <= 7.8 - SQL Injection (alta 8,1) · actualiza a 7.9.1',
      },
      {
        key: 'wp:9:plugin:abandonado',
        severity: 'warning',
        title: 'Vulnerable en edefrutos2023.xyz: Abandonado 1.0',
        detail: 'plugin · Abandonado - todas las versiones (alta 7,2) · sin versión corregida: desactívalo y bórralo',
      },
    ]);
    expect(keep).toEqual([]);
  });

  it('una instalación que no se pudo revisar conserva sus avisos; lo actualizado se resuelve', async () => {
    const result = await scanned();
    const active = [
      { key: 'wp:12:plugin:viejo', title: 'Vulnerable en ejemplo.es: Viejo 1.0' },
      { key: 'wp:9:plugin:borrado', title: 'Vulnerable en edefrutos2023.xyz: Borrado 2.0' },
      { key: 'wp:40:theme:x', title: 'Vulnerable en quitado.es: X 1.0' },
      { key: 'ssl:ejemplo.es', title: 'SSL' },
    ];
    const { keep, closings } = evaluateWordPress(result, active);
    expect(keep).toEqual(['wp:12:plugin:viejo']);
    expect(closings).toEqual({
      'wp:9:plugin:borrado': { outcome: 'recovered', title: 'Ya no es vulnerable: edefrutos2023.xyz: Borrado 2.0', detail: 'actualizado o eliminado' },
      'wp:40:theme:x': { outcome: 'unwatched', title: 'Ya no se vigila: quitado.es: X 1.0', detail: 'la instalación ya no aparece en WP Toolkit' },
    });
  });

  it('con AlertTracker: avisa una vez y da por resuelto lo que se actualiza', async () => {
    let now = NOW;
    const tracker = new AlertTracker({ now: () => now });
    const first = tracker.update(evaluateWordPress(await scanned(), tracker.list()));
    expect(first.map((e) => [e.type, e.key])).toEqual([
      ['trigger', 'wp:9:plugin:wp-rocket'],
      ['trigger', 'wp:9:plugin:ARMember'],
      ['trigger', 'wp:9:plugin:abandonado'],
    ]);
    tracker.markSent(first);
    const message = formatAlertMessage(first, { hostname: 'srv', now });
    expect(message.text).toContain('🔴 Vulnerable en edefrutos2023.xyz: WP Rocket 3.21.2');

    now += 60 * 60 * 1000;
    const updated = { ok: true, sites: [{ ...SITES[0], items: [] }, SITES[1]] };
    const second = tracker.update(evaluateWordPress(updated, tracker.list()));
    expect(second.map((e) => [e.type, e.key, e.outcome])).toEqual([
      ['resolve', 'wp:9:plugin:wp-rocket', 'recovered'],
      ['resolve', 'wp:9:plugin:ARMember', 'recovered'],
      ['resolve', 'wp:9:plugin:abandonado', 'recovered'],
    ]);
  });
});

describe('evaluateWordPressSites', () => {
  it('avisa de las webs que no se pueden leer y las cierra cuando vuelven', async () => {
    const tracker = new AlertTracker({ now: () => NOW });
    const first = tracker.update(evaluateWordPressSites({ sites: SITES }, tracker.list()));
    expect(first).toMatchObject([{ type: 'trigger', key: 'wpsite:12', title: 'WordPress con errores: ejemplo.es', detail: 'no se pudo revisar · sin base de datos' }]);
    tracker.markSent(first);
    const fixed = [SITES[0], { ...SITES[1], ok: true }];
    expect(tracker.update(evaluateWordPressSites({ sites: fixed }, tracker.list()))).toMatchObject([{ type: 'resolve', key: 'wpsite:12', outcome: 'recovered' }]);
  });
});

describe('formatUpdates', () => {
  it('una línea por web, sin pasarse del límite de Telegram', () => {
    const u = (n) => ({ name: `P${n}`, version: '1', updateVersion: '2' });
    const many = Array.from({ length: 17 }, (_, i) => ({ host: `w${i}.es`, updates: [u(1)] }));
    many[0].updates = Array.from({ length: 10 }, (_, i) => u(i));
    const { title, lines } = formatUpdates(many);
    expect(title).toBe('26 actualizaciones nuevas de WordPress');
    expect(lines[0]).toMatch(/^⬆️ w0\.es: P0 1 → 2, .*P7 1 → 2 y 2 más$/);
    expect(lines.at(-1)).toBe('…y en 2 webs más');
  });
});

describe('AlertMonitor con WordPress', () => {
  it('cuenta cada actualización una vez, reintenta si no llega y avisa de la versión siguiente', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-upd-'));
    const stateFile = path.join(dir, 'state.json');
    const send = vi.fn().mockRejectedValueOnce(new Error('sin red')).mockResolvedValue();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const make = () => new AlertMonitor({ channels: [{ name: 'telegram', target: 'chat', send }], fetchDomains: vi.fn(), stateFile, now: () => NOW });
    const site = { id: 1, host: 'a.es', ok: true, items: [], updates: [{ type: 'plugin', slug: 'x', name: 'X', version: '1', updateVersion: '2', available: true }, { type: 'plugin', slug: 'y', name: 'Y', version: '1', updateVersion: '2', available: false }] };
    const monitor = make();
    // También si solo faltó la base de fallos
    await monitor.handleWordPressResult({ ok: false, error: 'Wordfence', sites: [site] });
    await monitor.handleWordPressResult({ ok: true, sites: [site] });
    await monitor.handleWordPressResult({ ok: true, sites: [site] });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].text).toContain('1 actualización nueva de WordPress:\n⬆️ a.es: X 1 → 2');
    expect(send.mock.calls[1][0].text).not.toContain('Y 1');
    await monitor.tracker.writing;

    // Tras un reinicio no se repite, pero la versión siguiente sí se cuenta
    const again = make();
    await again.tracker.load();
    await again.handleWordPressResult({ ok: true, sites: [site] });
    expect(send).toHaveBeenCalledTimes(2);
    await again.handleWordPressResult({ ok: true, sites: [{ ...site, updates: [{ ...site.updates[0], updateVersion: '3' }] }] });
    expect(send).toHaveBeenCalledTimes(3);
    await again.tracker.writing;
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('con ALERT_WP_UPDATES=0 no cuenta las actualizaciones', async () => {
    const send = vi.fn().mockResolvedValue();
    const monitor = new AlertMonitor({ channels: [{ name: 'telegram', target: 'chat', send }], fetchDomains: vi.fn(), settings: getAlertSettings({ ALERT_WP_UPDATES: '0' }) });
    await monitor.handleWordPressResult({ ok: true, sites: [{ id: 1, host: 'a.es', ok: true, items: [], updates: [{ type: 'plugin', slug: 'x', name: 'X', available: true }] }] });
    expect(send).not.toHaveBeenCalled();
  });

  it('avisa con cada comprobación correcta e ignora las fallidas', async () => {
    const send = vi.fn().mockResolvedValue();
    const monitor = new AlertMonitor({ channels: [{ name: 'telegram', target: 'chat', send }], fetchDomains: vi.fn().mockResolvedValue([]), now: () => NOW });
    const scanner = new WordPressScanner({ fetchInventory: async () => SITES, feed: new VulnFeed({ apiKey: 'K', fetchChunks: feedOf() }) });
    await monitor.start({ wordpress: scanner });
    expect(monitor.status().wordpressChecks).toBe(true);
    await scanner.scan();
    await monitor.queue;
    // Un mensaje con los problemas y otro con las actualizaciones
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].text).toContain('WP Rocket 3.21.2');
    expect(send.mock.calls[0][0].text).toContain('WordPress con errores: ejemplo.es');
    expect(send.mock.calls[1][0].text).toContain('Astra 4.0 → 4.1');
    await monitor.handleWordPressResult({ ok: false, error: 'x' });
    await monitor.queue;
    expect(send).toHaveBeenCalledTimes(2);
    expect(monitor.tracker.list()).toHaveLength(4);
    monitor.stop();
  });

  it('sin clave de Wordfence no escucha al escáner', async () => {
    const monitor = new AlertMonitor({ channels: [{ name: 'telegram', target: 'chat', send: vi.fn() }], fetchDomains: vi.fn() });
    const scanner = new WordPressScanner({ fetchInventory: vi.fn(), feed: new VulnFeed({ apiKey: '' }) });
    await monitor.start({ wordpress: scanner });
    expect(monitor.status().wordpressChecks).toBe(false);
    expect(scanner.listeners.size).toBe(0);
    monitor.stop();
  });
});
