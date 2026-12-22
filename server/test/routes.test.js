import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { getDomainById, getDomains, getServerInfo, getServerIps, PleskApiError } from '../services/plesk.js';
import { getCertificateInfo, getCertificatesForDomains } from '../services/sslCertificate.js';
import { getActionLog, getServerStatistics, getWebspaceStatsBatch } from '../services/pleskXml.js';
import { appRouter } from '../routes/app.js';
import { metricsSampler, resetActivityCache } from '../routes/server.js';
import { setAlertMonitor } from '../routes/alerts.js';

vi.mock('../services/plesk.js', async (importOriginal) => ({
  PleskApiError: (await importOriginal()).PleskApiError,
  getDomains: vi.fn(),
  getDomainById: vi.fn(),
  getServerInfo: vi.fn(),
  getServerIps: vi.fn(),
  getClients: vi.fn(),
  getAdminUser: vi.fn(),
  runPleskCli: vi.fn(),
}));
vi.mock('../services/sslCertificate.js', () => ({
  getCertificatesForDomains: vi.fn(),
  getCertificateInfo: vi.fn(),
}));
vi.mock('../services/pleskXml.js', () => ({
  getActionLog: vi.fn(),
  getServerStatistics: vi.fn(),
  getWebspaceStatsBatch: vi.fn(),
}));

let server;
let baseUrl;

beforeAll(async () => {
  const app = express();
  app.use('/api', appRouter);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  metricsSampler.reset();
  resetActivityCache();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getServerIps.mockResolvedValue(['10.0.0.1']);
  getCertificatesForDomains.mockResolvedValue(new Map());
  getWebspaceStatsBatch.mockResolvedValue(new Map());
  getDomainById.mockResolvedValue([]);
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

async function get(path) {
  const res = await fetch(`${baseUrl}${path}`);
  return { status: res.status, body: await res.json() };
}

describe('GET /api/domains', () => {
  it('mapea dominios y subdominios de Plesk al formato del dashboard', async () => {
    getDomains.mockResolvedValue([
      { id: 1, name: 'ejemplo.es', status: 'active', created: '2024-01-01', base_domain_id: 0 },
      { id: 2, name: 'blog.ejemplo.es', status: '16', created: '2024-02-01', base_domain_id: 1 },
    ]);
    getDomainById.mockImplementation(async (id) =>
      id === 1 ? [{ id: 1, ip_addresses: [{ ipv4: '192.0.2.5' }] }] : [],
    );
    getCertificatesForDomains.mockResolvedValue(
      new Map([
        ['ejemplo.es', { status: 'valid', expiry: '2027-03-01' }],
        ['blog.ejemplo.es', { status: 'untrusted', expiry: '2027-03-01', error: 'DEPTH_ZERO_SELF_SIGNED_CERT' }],
      ]),
    );
    const subscription = { diskUsage: 500, diskQuota: 10240, bandwidth: 1.5, domainExpiry: '2027-06-30' };
    getWebspaceStatsBatch.mockResolvedValue(new Map([['1', subscription], ['2', subscription]]));

    const { status, body } = await get('/domains');
    expect(status).toBe(200);
    expect(body[0]).toMatchObject({
      id: '1',
      name: 'ejemplo.es',
      ip: '192.0.2.5',
      status: 'active',
      sslStatus: 'valid',
      sslExpiry: '2027-03-01',
      domainExpiry: '2027-06-30',
      diskUsage: 500,
      bandwidth: 1.5,
      isSubdomain: false,
      subscriptionId: '1',
      sharedStats: false,
      pleskOverviewType: 'site',
    });
    expect(body[0]).not.toHaveProperty('sslError');
    expect(body[1]).toMatchObject({
      id: '2',
      ip: '10.0.0.1', // sin IP propia: la primera del servidor
      status: 'inactive', // 16 = suspendido
      sslStatus: 'untrusted',
      sslError: 'DEPTH_ZERO_SELF_SIGNED_CERT',
      isSubdomain: true,
      subscriptionId: '1',
      sharedStats: true, // no sumar su tráfico con el de la suscripción
      pleskOverviewType: 'domain',
    });
  });

  it('marca expectedInactive en los inactivos de PLESK_DOMAINS_EXPECTED_INACTIVE y sus subdominios', async () => {
    vi.stubEnv('PLESK_DOMAINS_EXPECTED_INACTIVE', ' Viejo.es , *.otro.org');
    getDomains.mockResolvedValue([
      { id: 1, name: 'viejo.es', status: 'suspended' },
      { id: 2, name: 'tienda.viejo.es', status: '16', base_domain_id: 1 },
      { id: 3, name: 'a.otro.org', status: 'disabled' },
      { id: 4, name: 'otro.org', status: 'disabled' },
      { id: 5, name: 'noviejo.es', status: 'suspended' },
      { id: 6, name: 'activo.viejo.es', status: 'active', base_domain_id: 1 },
    ]);
    const { body } = await get('/domains');
    expect(body.map((d) => d.expectedInactive)).toEqual([true, true, true, true, false, false]);
  });

  it('sin PLESK_DOMAINS_EXPECTED_INACTIVE ningún inactivo es esperado', async () => {
    vi.stubEnv('PLESK_DOMAINS_EXPECTED_INACTIVE', '');
    getDomains.mockResolvedValue([{ id: 1, name: 'viejo.es', status: 'suspended' }]);
    const { body } = await get('/domains');
    expect(body[0]).toMatchObject({ status: 'inactive', expectedInactive: false });
  });

  it('sin estadísticas de la XML API convierte el tráfico de la REST de bytes a GB', async () => {
    getDomains.mockResolvedValue([{ id: 3, name: 'b.es' }]);
    getDomainById.mockResolvedValue([{ id: 3, stat: { traffic: 512 * 1024 ** 2 } }]);
    const { body } = await get('/domains');
    expect(body[0].bandwidth).toBe(0.5);
    expect(body[0].sslStatus).toBe('none');
  });

  it('si falla el detalle de un dominio, lo devuelve igualmente con los datos básicos', async () => {
    getDomains.mockResolvedValue([{ id: 4, name: 'c.es' }]);
    getDomainById.mockRejectedValue(new Error('timeout'));
    const { status, body } = await get('/domains');
    expect(status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: '4', ip: '10.0.0.1' });
  });

  it('responde 500 si Plesk no devuelve la lista', async () => {
    getDomains.mockRejectedValue(new Error('No se puede conectar a Plesk (ECONNREFUSED)'));
    const { status, body } = await get('/domains');
    expect(status).toBe(500);
    expect(body.message).toContain('ECONNREFUSED');
  });
});

describe('GET /api/domains/:id', () => {
  it('rechaza ids no numéricos sin llamar a Plesk', async () => {
    const { status } = await get('/domains/..%2Fserver');
    expect(status).toBe(400);
    expect(getDomainById).not.toHaveBeenCalled();
  });

  it('responde 404 si Plesk no conoce el dominio', async () => {
    getDomainById.mockRejectedValue(new PleskApiError('Plesk API error 404: not found', 404));
    expect((await get('/domains/99')).status).toBe(404);
  });

  it('devuelve el dominio con su certificado real', async () => {
    getDomainById.mockResolvedValue([{ id: 5, name: 'd.es' }]);
    getCertificateInfo.mockResolvedValue({ status: 'expiring', expiry: '2026-12-20' });
    const { status, body } = await get('/domains/5');
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: '5', sslStatus: 'expiring', sslExpiry: '2026-12-20' });
    expect(getCertificateInfo).toHaveBeenCalledWith('d.es');
  });
});

describe('GET /api/server', () => {
  it('sin XML API las métricas van a null, nunca inventadas', async () => {
    getServerInfo.mockResolvedValue({ hostname: 'srv.test', platform: 'Ubuntu', panel_version: '18.0.70' });
    getServerStatistics.mockResolvedValue(null);
    const { body } = await get('/server');
    expect(body).toMatchObject({
      hostname: 'srv.test',
      os: 'Ubuntu',
      pleskVersion: '18.0.70',
      cpuUsage: null,
      ramUsage: null,
      diskUsage: null,
      uptime: null,
      services: null,
      metricsAvailable: false,
    });
  });

  it('acota la CPU y anula usos cuyo total Plesk no informó', async () => {
    getServerInfo.mockResolvedValue({ hostname: 'srv.test' });
    getServerStatistics.mockResolvedValue({
      cpuUsage: 140, cpuUsageNote: 'estimated',
      ramUsage: 3, ramTotal: 0,
      diskUsage: 40, diskTotal: 100,
      uptime: '2d', services: [],
    });
    const { body } = await get('/server');
    expect(body).toMatchObject({
      cpuUsage: 100,
      cpuUsageNote: 'estimated',
      ramUsage: null,
      ramTotal: null,
      diskUsage: 40,
      diskTotal: 100,
      metricsAvailable: true,
    });
  });

  it('responde 500 si falla la API REST', async () => {
    getServerInfo.mockRejectedValue(new Error('401'));
    getServerStatistics.mockResolvedValue(null);
    expect((await get('/server')).status).toBe(500);
  });

  it('reutiliza una consulta reciente en lugar de volver a preguntar a Plesk', async () => {
    getServerInfo.mockResolvedValue({ hostname: 'srv.test' });
    getServerStatistics.mockResolvedValue({ cpuUsage: 20, ramUsage: 1, ramTotal: 4, diskUsage: 30, diskTotal: 100 });
    await get('/server');
    await get('/server');
    expect(getServerStatistics).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/server/history', () => {
  it('devuelve las muestras guardadas al consultar el servidor', async () => {
    getServerInfo.mockResolvedValue({ hostname: 'srv.test' });
    getServerStatistics.mockResolvedValue({ cpuUsage: 20, ramUsage: 1, ramTotal: 4, diskUsage: 30, diskTotal: 100 });
    await get('/server');
    const { status, body } = await get('/server/history?range=24h');
    expect(status).toBe(200);
    expect(body).toMatchObject({ range: '24h', sampling: false, intervalMs: 300000 });
    expect(body.samples).toEqual([{ t: expect.any(Number), cpu: 20, ram: 25, disk: 30 }]);
  });

  it('sin métricas de la XML API no guarda muestras', async () => {
    getServerInfo.mockResolvedValue({ hostname: 'srv.test' });
    getServerStatistics.mockResolvedValue(null);
    await get('/server');
    expect((await get('/server/history')).body.samples).toEqual([]);
  });

  it('rechaza rangos desconocidos', async () => {
    expect((await get('/server/history?range=1y')).status).toBe(400);
  });
});

describe('GET /api/server/activity', () => {
  const event = (id) => ({ id, type: 'created', time: 1765972800000, class: 'domain', objectId: 'a.es', user: 'admin', host: '203.0.113.7' });

  function withXmlApi() {
    vi.stubEnv('PLESK_URL', 'https://plesk.test:8443');
    vi.stubEnv('PLESK_USER', 'admin');
    vi.stubEnv('PLESK_PASSWORD', 'secreta');
  }

  it('devuelve las últimas acciones, 50 por defecto', async () => {
    withXmlApi();
    getActionLog.mockResolvedValue(Array.from({ length: 80 }, (_, i) => event(80 - i)));
    const { status, body } = await get('/server/activity');
    expect(status).toBe(200);
    expect(body.available).toBe(true);
    expect(body.events).toHaveLength(50);
    expect(body.events[0]).toEqual(event(80));
  });

  it('respeta limit y reutiliza la consulta reciente', async () => {
    withXmlApi();
    getActionLog.mockResolvedValue([event(3), event(2), event(1)]);
    expect((await get('/server/activity?limit=2')).body.events).toEqual([event(3), event(2)]);
    expect((await get('/server/activity?limit=3')).body.events).toHaveLength(3);
    expect(getActionLog).toHaveBeenCalledTimes(1);
  });

  it('sin credenciales de la XML API indica que no está disponible, sin llamar a Plesk', async () => {
    vi.stubEnv('PLESK_USER', '');
    const { status, body } = await get('/server/activity');
    expect(status).toBe(200);
    expect(body).toEqual({ available: false, events: [] });
    expect(getActionLog).not.toHaveBeenCalled();
  });

  it('responde 502 si Plesk no devuelve el registro, y no guarda el fallo', async () => {
    withXmlApi();
    getActionLog.mockResolvedValueOnce(null).mockResolvedValueOnce([event(1)]);
    expect((await get('/server/activity')).status).toBe(502);
    expect((await get('/server/activity')).body.events).toEqual([event(1)]);
  });

  it('rechaza un limit fuera de rango', async () => {
    withXmlApi();
    for (const limit of ['0', '201', 'abc', '2.5']) {
      expect((await get(`/server/activity?limit=${limit}`)).status).toBe(400);
    }
  });
});

describe('GET /api/server/logs', () => {
  let dir;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'logs-route-'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('lista las fuentes de LOG_FILES', async () => {
    vi.stubEnv('LOG_FILES', 'nginx=/var/log/nginx/error.log');
    expect((await get('/server/logs')).body).toEqual({ sources: [{ id: '1', name: 'nginx', path: '/var/log/nginx/error.log' }] });
  });

  it('sin LOG_FILES no hay fuentes', async () => {
    vi.stubEnv('LOG_FILES', '');
    expect((await get('/server/logs')).body).toEqual({ sources: [] });
  });

  it('devuelve las últimas líneas de una fuente por su id', async () => {
    const file = path.join(dir, 'error.log');
    await fs.writeFile(file, 'a\nb [error]\nc\n');
    vi.stubEnv('LOG_FILES', `app=${file}`);
    const { status, body } = await get('/server/logs/1?lines=2');
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: '1', name: 'app', available: true });
    expect(body.lines).toEqual([{ text: 'c', level: 'info' }, { text: 'b [error]', level: 'error' }]);
  });

  it('un fichero que no existe se informa sin error HTTP', async () => {
    vi.stubEnv('LOG_FILES', `app=${path.join(dir, 'no.log')}`);
    const { status, body } = await get('/server/logs/1');
    expect(status).toBe(200);
    expect(body).toMatchObject({ available: false, reason: 'not_found' });
  });

  it('una fuente desconocida da 404 y no acepta rutas', async () => {
    vi.stubEnv('LOG_FILES', `app=${path.join(dir, 'a.log')}`);
    expect((await get('/server/logs/2')).status).toBe(404);
    expect((await get('/server/logs/%2Fetc%2Fpasswd')).status).toBe(404);
  });

  it('rechaza un lines fuera de rango', async () => {
    vi.stubEnv('LOG_FILES', `app=${path.join(dir, 'a.log')}`);
    expect((await get('/server/logs/1?lines=0')).status).toBe(400);
    expect((await get('/server/logs/1?lines=1001')).status).toBe(400);
  });
});

describe('GET /api/config', () => {
  it('deriva la base del panel y el host SSH de PLESK_URL', async () => {
    vi.stubEnv('PLESK_URL', 'https://panel.ejemplo.es:8443/api/v2/');
    expect((await get('/config')).body).toEqual({
      pleskPanelBase: 'https://panel.ejemplo.es:8443',
      sshHost: 'panel.ejemplo.es',
    });
  });

  it.each(['https://127.0.0.1:8443', 'https://localhost:8443', 'https://[::1]:8443'])(
    'con Plesk en la propia máquina (%s) da la dirección pública, nunca la interna',
    async (url) => {
      vi.stubEnv('PLESK_URL', url);
      vi.stubEnv('PLESK_PUBLIC_URL', '');
      expect((await get('/config')).body).toEqual({ pleskPanelBase: null, sshHost: null });
      vi.stubEnv('PLESK_PUBLIC_URL', 'https://panel.ejemplo.es:8443/');
      expect((await get('/config')).body).toEqual({ pleskPanelBase: 'https://panel.ejemplo.es:8443', sshHost: 'panel.ejemplo.es' });
    },
  );

  it('sin PLESK_URL no expone nada', async () => {
    vi.stubEnv('PLESK_URL', '');
    expect((await get('/config')).body).toEqual({ pleskPanelBase: null, sshHost: null });
  });
});

describe('/api/alerts', () => {
  afterEach(async () => {
    const { AlertMonitor } = await import('../services/alertMonitor.js');
    setAlertMonitor(new AlertMonitor({ channels: [], fetchDomains: vi.fn() }));
  });

  it('sin canales indica que están desactivados', async () => {
    const { status, body } = await get('/alerts');
    expect(status).toBe(200);
    expect(body).toMatchObject({ enabled: false, channels: [], active: [] });
    expect(body.settings).toEqual({ diskPercent: 90, ramPercent: 95, sslDays: 14, remindHours: 24 });
  });

  it('la prueba exige la cabecera propia, canales y un tiempo entre envíos', async () => {
    const { AlertMonitor } = await import('../services/alertMonitor.js');
    const post = (headers = { 'X-EDF-Request': '1' }) => fetch(`${baseUrl}/alerts/test`, { method: 'POST', headers });
    expect((await post({})).status).toBe(403);
    expect((await post()).status).toBe(409);

    const send = vi.fn().mockResolvedValue();
    setAlertMonitor(new AlertMonitor({ channels: [{ name: 'email', target: 'yo@example.com', send }], fetchDomains: vi.fn() }));
    const ok = await post();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ results: [{ channel: 'email', ok: true }] });
    const again = await post();
    expect(again.status).toBe(429);
    expect(again.headers.get('retry-after')).toBe('30');
    expect((await get('/alerts')).status).toBe(200);
  });
});

describe('/api/server/wordpress', () => {
  it('sin WORDFENCE_API_KEY indica que no está configurado y no comprueba nada', async () => {
    vi.stubEnv('WORDFENCE_API_KEY', '');
    const { status, body } = await get('/server/wordpress');
    expect(status).toBe(200);
    expect(body).toMatchObject({ configured: false, scanning: false, lastScanAt: null, sites: null });
    const post = (headers = { 'X-EDF-Request': '1' }) => fetch(`${baseUrl}/server/wordpress/scan`, { method: 'POST', headers });
    expect((await post({})).status).toBe(403);
    expect((await post()).status).toBe(409);
  });

  it('con clave, «Comprobar ahora» arranca una comprobación y limita las pulsaciones', async () => {
    vi.stubEnv('WORDFENCE_API_KEY', 'CLAVE');
    const { runPleskCli } = await import('../services/plesk.js');
    runPleskCli.mockResolvedValue({ code: 1, stdout: '', stderr: 'WP Toolkit no está instalado' });
    const post = () => fetch(`${baseUrl}/server/wordpress/scan`, { method: 'POST', headers: { 'X-EDF-Request': '1' } });
    const first = await post();
    expect(first.status).toBe(202);
    expect(await first.json()).toMatchObject({ started: true });
    const { wordpressScanner } = await import('../routes/server.js');
    await wordpressScanner.inflight;
    wordpressScanner.stop();
    const { body } = await get('/server/wordpress');
    expect(body).toMatchObject({ configured: true, error: { message: 'WP Toolkit: WP Toolkit no está instalado' } });
    const again = await post();
    expect(again.status).toBe(429);
    expect(Number(again.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('/api/server/wordpress/plugins', () => {
  it('busca en la última lista, y lo que cambia algo exige la cabecera X-EDF-Request', async () => {
    const { runtimeFor } = await import('../routes/server.js');
    const plugins = runtimeFor({ id: 'principal' }).plugins;
    plugins.setInventory([
      { id: 1, host: 'a.es', url: 'https://a.es', ok: true, software: [{ type: 'plugin', slug: 'wp-rocket', name: 'WP Rocket', version: '3.2', status: 'active' }] },
    ]);
    const { status, body } = await get('/server/wordpress/plugins/search?q=Rocket');
    expect(status).toBe(200);
    expect(body).toEqual({ results: [{ type: 'plugin', slug: 'wp-rocket', title: 'WP Rocket', sites: [{ id: 1, host: 'a.es', url: 'https://a.es', version: '3.2', status: 'active' }] }], failed: [] });
    expect((await get('/server/wordpress/plugins')).body).toMatchObject({ sites: 1, refreshing: false, job: null });

    for (const p of ['refresh', 'upload', 'update']) {
      const res = await fetch(`${baseUrl}/server/wordpress/plugins/${p}`, { method: 'POST' });
      expect(res.status).toBe(403);
    }
  });

  it('valida la actualización y no acepta un ZIP en JSON', async () => {
    const own = { 'X-EDF-Request': '1', 'Content-Type': 'application/json' };
    const update = await fetch(`${baseUrl}/server/wordpress/plugins/update`, {
      method: 'POST',
      headers: own,
      body: JSON.stringify({ uploadId: 'x', slug: 'wp-rocket', siteIds: [1], activate: 'all', confirm: 'otro' }),
    });
    expect(update.status).toBe(400);
    expect((await update.json()).message).toMatch(/escribe exactamente «wp-rocket»/);
    const upload = await fetch(`${baseUrl}/server/wordpress/plugins/upload`, { method: 'POST', headers: own, body: '{}' });
    expect(upload.status).toBe(415);
  });

  it('un servidor añadido no admite subir ZIP', async () => {
    const { runtimeFor } = await import('../routes/server.js');
    const plugins = runtimeFor({ id: 'remoto-test' }).plugins;
    expect(await plugins.uploadProblem()).toMatch(/servidor donde está instalado el panel/);
  });
});
