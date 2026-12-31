import http from 'http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AlertMonitor } from '../services/alertMonitor.js';
import { getAlertSettings } from '../services/alerts.js';
import { getPanelCertificate } from '../services/sslCertificate.js';
import { checkWeb, checkWebs, webTargets } from '../services/webCheck.js';

const NOW = Date.parse('2026-12-31T12:00:00Z');

describe('checkWeb', () => {
  let server;
  let base;
  beforeAll(async () => {
    const routes = {
      '/ok': [200, 'hola'],
      '/privada': [401, ''],
      '/rota': [500, ''],
      '/redirige': [301, '', { Location: '/rota' }],
      '/fuera': [302, '', { Location: 'http://otra.invalid/' }],
      '/bucle': [302, '', { Location: '/bucle' }],
      '/critico': [200, '<html><p>Ha habido un error crítico en esta web.</p>'],
      '/articulo': [200, `<p>There has been a critical error on this website</p>${'x'.repeat(3000)}`],
    };
    server = http.createServer((req, res) => {
      if (req.url === '/lenta') return;
      const [code, body, headers] = routes[req.url];
      res.writeHead(code, headers).end(body);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    return new Promise((r) => server.close(r));
  });

  it.each([
    ['/ok', 'up', 200],
    ['/privada', 'up', 401],
    ['/rota', 'error', 500],
    ['/redirige', 'error', 500],
    ['/fuera', 'up', 302],
    ['/bucle', 'up', 302],
    ['/critico', 'error', 200],
    ['/articulo', 'up', 200],
  ])('%s → %s', async (path, state, code) => {
    expect(await checkWeb(base + path)).toMatchObject({ state, code });
  });

  it('distingue la que no contesta, la que rechaza y la que no resuelve', async () => {
    expect(await checkWeb(`${base}/lenta`, { timeoutMs: 50 })).toMatchObject({ state: 'down', code: null });
    expect(await checkWeb('https://127.0.0.1:1/')).toEqual({ state: 'down', code: null, detail: 'rechaza la conexión' });
    expect(await checkWeb('https://no-existe.invalid/')).toMatchObject({ state: 'unknown' });
  });
});

describe('webTargets', () => {
  it('dominios activos y WordPress en carpetas, sin los excluidos', () => {
    const domains = [
      { name: 'A.es', status: 'active' },
      { name: 'parado.es', status: 'inactive' },
      { name: '*.a.es', status: 'active' },
      { name: 'dev.pruebas.es', status: 'active' },
    ];
    const sites = [{ url: 'https://a.es' }, { url: 'https://www.a.es/blog/' }, { url: 'https://parado.es/blog' }, { url: 'mal' }];
    expect(webTargets(domains, sites, ['pruebas.es'])).toEqual([
      { name: 'a.es', url: 'https://a.es/' },
      { name: 'www.a.es/blog', url: 'https://www.a.es/blog/' },
    ]);
  });

  it('checkWebs las comprueba todas', async () => {
    const targets = Array.from({ length: 9 }, (_, i) => ({ name: `w${i}`, url: `https://w${i}/` }));
    const results = await checkWebs(targets, async () => ({ state: 'up', code: 200, detail: '' }));
    expect(results.map((r) => r.name).sort()).toEqual(targets.map((t) => t.name));
  });
});

describe('getPanelCertificate', () => {
  const info = (over) => vi.fn().mockResolvedValue({ status: 'valid', expiry: '2027-03-31', ...over });

  it('mira la dirección pública y su puerto', async () => {
    const getInfo = info();
    expect(await getPanelCertificate({ url: 'https://127.0.0.1:8443', publicUrl: 'https://vps.es:8443' }, getInfo)).toEqual({
      name: 'vps.es:8443',
      label: 'panel de Plesk (vps.es:8443)',
      sslStatus: 'valid',
      sslExpiry: '2027-03-31',
    });
    expect(getInfo).toHaveBeenCalledWith('vps.es', 8443);
  });

  it('autofirmado: solo es un problema si no se ha aceptado a propósito', async () => {
    const getInfo = info({ status: 'untrusted' });
    expect((await getPanelCertificate({ url: 'https://vps.es:8443' }, getInfo)).sslStatus).toBe('untrusted');
    expect((await getPanelCertificate({ url: 'https://vps.es:8443', insecureTls: true }, getInfo)).sslStatus).toBe('valid');
    expect((await getPanelCertificate({ url: 'https://127.0.0.1:8443' }, getInfo)).sslStatus).toBe('valid');
    expect(await getPanelCertificate({ url: '' }, getInfo)).toBeNull();
  });
});

describe('AlertMonitor: certificado de Plesk y webs', () => {
  const settings = getAlertSettings({});
  const make = (over) => {
    const send = vi.fn().mockResolvedValue();
    const monitor = new AlertMonitor({ channels: [{ name: 'telegram', target: 'chat', send }], fetchDomains: vi.fn().mockResolvedValue([{ name: 'a.es', status: 'active', sslStatus: 'valid', sslExpiry: '2027-03-01' }]), settings, now: () => NOW, ...over });
    return { monitor, send };
  };

  it('avisa del certificado de Plesk vencido aunque por eso falle la API, y cuando se renueva', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const panel = (sslStatus, sslExpiry) => ({ name: 'vps.es:8443', label: 'panel de Plesk (vps.es:8443)', sslStatus, sslExpiry });
    const { monitor, send } = make({
      fetchDomains: vi.fn().mockRejectedValue(new Error('certificate has expired')),
      fetchPanelCert: vi.fn().mockResolvedValueOnce(panel('expired', '2026-12-30')).mockResolvedValueOnce(panel('unknown', '')).mockResolvedValueOnce(panel('valid', '2027-03-31')),
    });
    await monitor.checkSsl();
    expect(send.mock.calls[0][0].text).toContain('🔴 SSL vencido: panel de Plesk (vps.es:8443) — venció el 2026-12-30');
    await monitor.checkSsl();
    expect(send).toHaveBeenCalledTimes(1);
    await monitor.checkSsl();
    expect(send.mock.calls[1][0].text).toContain('✅ SSL en regla: panel de Plesk (vps.es:8443)');
    vi.restoreAllMocks();
  });

  it('una web avisa al segundo fallo seguido y cuando vuelve', async () => {
    const result = (state, detail = '') => [{ name: 'a.es', state, detail }];
    const probeWebs = vi.fn()
      .mockResolvedValueOnce(result('error', 'responde con error 500'))
      .mockResolvedValueOnce(result('up'))
      .mockResolvedValueOnce(result('error', 'responde con error 500'))
      .mockResolvedValueOnce(result('error', 'responde con error 500'))
      .mockResolvedValueOnce(result('unknown'))
      .mockResolvedValueOnce(result('up'));
    const { monitor, send } = make({ probeWebs });
    for (let i = 0; i < 3; i++) await monitor.checkWebs();
    expect(send).not.toHaveBeenCalled();
    expect(probeWebs).toHaveBeenCalledWith([{ name: 'a.es', url: 'https://a.es/' }]);
    await monitor.checkWebs();
    expect(send.mock.calls[0][0].text).toContain('🔴 Web con error: a.es — responde con error 500');
    await monitor.checkWebs();
    expect(send).toHaveBeenCalledTimes(1);
    await monitor.checkWebs();
    expect(send.mock.calls[1][0].text).toContain('✅ a.es vuelve a responder');
    expect(monitor.status()).toMatchObject({ webChecks: true, lastWebCheck: { at: NOW, checked: 1 } });
  });

  it('sin la lista de dominios no toca nada', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const probeWebs = vi.fn();
    const { monitor } = make({ probeWebs, fetchDomains: vi.fn().mockRejectedValue(new Error('x')) });
    await monitor.checkWebs();
    expect(probeWebs).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
