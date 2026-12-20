import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import axios from 'axios';
import { appRouter } from '../routes/app.js';
import { setAlertMonitor } from '../routes/alerts.js';
import { startExtraServers } from '../routes/servers.js';
import { dropRuntime } from '../routes/server.js';
import { AlertMonitor } from '../services/alertMonitor.js';
import { ServerInputError, ServerRegistry, buildServer, primaryServer, serverRegistry, toPublic } from '../services/servers.js';

vi.mock('axios', () => ({ default: vi.fn() }));
vi.mock('../services/sslCertificate.js', () => ({ getCertificatesForDomains: async () => new Map(), getCertificateInfo: async () => null }));

const input = (over) => ({ name: 'Tienda', url: 'https://otro.test:8443', apiKey: 'CLAVE-1', user: 'admin', password: 'SECRETA-1', ...over });

beforeEach(() => {
  vi.stubEnv('PLESK_URL', 'https://principal.test:8443');
  vi.stubEnv('PLESK_API_KEY', 'CLAVE-0');
  vi.stubEnv('PLESK_USER', 'admin');
  vi.stubEnv('PLESK_PASSWORD', 'SECRETA-0');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('buildServer', () => {
  it('normaliza la dirección y las listas', () => {
    expect(buildServer(input({ url: 'otro.test:8443/login', expectedStopped: 'fail2ban, php', name: '  Tienda ' }))).toMatchObject({
      id: expect.stringMatching(/^s[0-9a-f]{12}$/),
      name: 'Tienda',
      url: 'https://otro.test:8443',
      insecureTls: false,
      expectedStopped: ['fail2ban', 'php'],
      expectedInactive: [],
    });
  });

  it.each([
    ['sin nombre', { name: ' ' }, /Nombre/],
    ['http sin cifrar', { url: 'http://otro.test:8880' }, /https/],
    ['credenciales en la URL', { url: 'https://a:b@otro.test' }, /URL/],
    ['URL imposible', { url: 'https://' }, /Dirección/],
    ['sin API key', { apiKey: '' }, /API key/],
    ['usuario sin contraseña', { password: '' }, /Contraseña/],
    ['contraseña sin usuario', { user: '' }, /Usuario/],
    ['salto de línea en la clave', { apiKey: 'a\nX-Otra: 1' }, /no válidos/],
    ['tipo inesperado', { name: { a: 1 } }, /no válido/],
  ])('rechaza: %s', (_, over, message) => {
    expect(() => buildServer(input(over))).toThrow(ServerInputError);
    expect(() => buildServer(input(over))).toThrow(message);
  });

  it('al editar, los secretos vacíos conservan los guardados solo si no cambia el destino', () => {
    const current = buildServer(input());
    const empty = { apiKey: '', password: '' };
    expect(buildServer(input({ ...empty, name: 'Nuevo' }), current)).toMatchObject({ id: current.id, name: 'Nuevo', apiKey: 'CLAVE-1', password: 'SECRETA-1' });
    expect(() => buildServer(input({ ...empty, url: 'https://atacante.test' }), current)).toThrow(/API key/);
    expect(() => buildServer(input({ apiKey: 'x', password: '', url: 'https://atacante.test' }), current)).toThrow(/Contraseña/);
    expect(() => buildServer(input({ ...empty, user: 'otro' }), current)).toThrow(/Contraseña/);
    expect(buildServer(input({ ...empty, user: '' }), current)).toMatchObject({ user: '', password: '' });
  });

  it('toPublic no deja salir ningún secreto', () => {
    expect(JSON.stringify([toPublic(buildServer(input())), toPublic(primaryServer())])).not.toMatch(/CLAVE|SECRETA/);
  });
});

describe('ServerRegistry', () => {
  let dir;
  let file;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'servers-'));
    file = path.join(dir, 'servers.json');
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('guarda con permisos 600 y lo recupera al reiniciar', async () => {
    const a = new ServerRegistry({ file });
    await a.put(buildServer(input()));
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    const b = new ServerRegistry({ file });
    await b.load();
    expect(b.extra).toEqual(a.extra);
    expect(b.list().map((s) => s.name)).toEqual(['Servidor principal', 'Tienda']);
    await b.remove(b.extra[0].id);
    expect(b.extra).toEqual([]);
  });

  it('un fichero dañado no se sobrescribe', async () => {
    await fs.writeFile(file, '{"servers": [');
    const r = new ServerRegistry({ file });
    await r.load();
    await expect(r.put(buildServer(input()))).rejects.toThrow(/servers.json/);
    expect(await fs.readFile(file, 'utf8')).toBe('{"servers": [');
  });

  it('no admite el mismo servidor dos veces', async () => {
    const r = new ServerRegistry();
    await r.put(buildServer(input()));
    await expect(r.put(buildServer(input({ name: 'Otra' })))).rejects.toThrow('ya está añadido como «Tienda»');
    await expect(r.put(buildServer(input({ url: 'https://principal.test:8443' })))).rejects.toThrow(/ya está añadido/);
  });

  it('sin PLESK_URL, el principal solo aparece si no hay otro', async () => {
    vi.stubEnv('PLESK_URL', '');
    const r = new ServerRegistry();
    expect(r.list()).toHaveLength(1);
    await r.put(buildServer(input()));
    expect(r.list().map((s) => s.name)).toEqual(['Tienda']);
  });
});

describe('/api/servers', () => {
  let http;
  let baseUrl;
  let dir;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', appRouter);
    await new Promise((resolve) => {
      http = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${http.address().port}/api`;
  });
  afterAll(() => new Promise((resolve) => http.close(resolve)));

  /** Un Plesk de mentira por host: cada uno solo acepta sus credenciales */
  const KEYS = { 'principal.test': ['CLAVE-0', 'SECRETA-0'], 'otro.test': ['CLAVE-1', 'SECRETA-1'] };
  const GB = 1024 ** 3;
  beforeEach(async () => {
    axios.mockReset();
    axios.mockImplementation(async ({ url, headers }) => {
      const { hostname, pathname } = new URL(url);
      const [key, password] = KEYS[hostname];
      if (pathname.endsWith('agent.php')) {
        if (headers.HTTP_AUTH_PASSWD !== password) {
          return { data: '<packet><system><status>error</status><errcode>1001</errcode><errtext>Login o contraseña incorrectos</errtext></system></packet>' };
        }
        return {
          data: `<packet><server><get><result><status>ok</status><stat><load_avg><l1>5</l1></load_avg>
            <mem><total>${8 * GB}</total><used>${2 * GB}</used></mem>
            <diskspace><device><total>${100 * GB}</total><used>${(hostname === 'otro.test' ? 95 : 10) * GB}</used></device></diskspace>
          </stat></result></get></server></packet>`,
        };
      }
      if (headers['X-API-Key'] !== key) throw Object.assign(new Error('401'), { response: { status: 401, data: 'Unauthorized' } });
      if (pathname === '/api/v2/domains') return { data: [{ id: 1, name: `web.${hostname}` }] };
      if (pathname === '/api/v2/server') return { data: { hostname } };
      return { data: [] };
    });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'servers-api-'));
    await startExtraServers({ dir, file: path.join(dir, 'servers.json') });
  });
  afterEach(async () => {
    for (const s of [...serverRegistry.extra]) await call('DELETE', `/servers/${s.id}`);
    setAlertMonitor(new AlertMonitor({ channels: [], fetchDomains: vi.fn() }));
    await dropRuntime('principal');
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function call(method, url, body, headers = { 'X-EDF-Request': '1' }) {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  const add = async (over) => (await call('POST', '/servers', input(over))).body.server;

  it('añade un servidor y cada petición va al suyo, con sus credenciales', async () => {
    const created = await call('POST', '/servers', input());
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toMatch(/CLAVE|SECRETA/);
    const { id } = created.body.server;
    const { body } = await call('GET', '/servers');
    expect(body.servers.map((s) => s.name)).toEqual(['Servidor principal', 'Tienda']);
    expect(JSON.stringify(body)).not.toMatch(/CLAVE|SECRETA/);

    axios.mockClear();
    expect((await call('GET', `/domains?server=${id}`)).body[0].name).toBe('web.otro.test');
    expect((await call('GET', `/server?server=${id}`)).body.hostname).toBe('otro.test');
    expect((await call('GET', `/config?server=${id}`)).body.sshHost).toBe('otro.test');
    for (const url of ['/clients', '/user', '/domains/1', '/server/activity', '/plesk-test']) await call('GET', `${url}?server=${id}`);
    // Ninguna llamada se escapa al principal, ni sigue redirecciones con las credenciales puestas
    expect(axios.mock.calls.length).toBeGreaterThan(6);
    for (const [opts] of axios.mock.calls) {
      expect(new URL(opts.url).hostname).toBe('otro.test');
      expect(opts.maxRedirects).toBe(0);
    }
    expect((await call('GET', '/domains')).body[0].name).toBe('web.principal.test');
  });

  it('no guarda lo que no conecta, salvo que se pida', async () => {
    const badKey = await call('POST', '/servers', input({ apiKey: 'mala' }));
    expect(badKey).toMatchObject({ status: 422, body: { message: expect.stringContaining('rechaza la API key') } });
    const badPassword = await call('POST', '/servers', input({ password: 'mala' }));
    expect(badPassword).toMatchObject({ status: 422, body: { message: expect.stringContaining('Login o contraseña incorrectos') } });
    expect(serverRegistry.extra).toEqual([]);
    expect((await call('POST', '/servers', { ...input({ apiKey: 'mala' }), force: true })).status).toBe(201);
  });

  it('cambiar o borrar exige la cabecera propia; el principal no se toca', async () => {
    const { id } = await add();
    for (const [method, url] of [['POST', '/servers'], ['PUT', `/servers/${id}`], ['DELETE', `/servers/${id}`]]) {
      expect((await call(method, url, method === 'DELETE' ? undefined : input(), {})).status).toBe(403);
    }
    expect((await call('PUT', '/servers/principal', input())).status).toBe(409);
    expect((await call('DELETE', '/servers/principal')).status).toBe(409);
    expect((await call('POST', '/servers', input({ url: 'http://x.test' }))).status).toBe(400);
  });

  it('edita sin reenviar los secretos, guarda su histórico y al borrarlo no deja rastro', async () => {
    const { id } = await add();
    await vi.waitFor(async () => expect((await call('GET', `/server/history?server=${id}`)).body.samples).toHaveLength(1));
    const edited = await call('PUT', `/servers/${id}`, input({ name: 'Web', apiKey: '', password: '' }));
    expect(edited).toMatchObject({ status: 200, body: { server: { id, name: 'Web' } } });
    expect((await call('GET', `/server/history?server=${id}`)).body).toMatchObject({ sampling: true, samples: [{ disk: 95 }] });

    expect((await call('DELETE', `/servers/${id}`)).status).toBe(200);
    expect((await fs.readdir(dir)).filter((f) => f.includes(id))).toEqual([]);
    expect((await call('GET', `/domains?server=${id}`)).status).toBe(404);
    expect((await call('GET', '/domains?server=a&server=b')).status).toBe(404);
  });

  it('los logs son los de esta máquina: de otro servidor no se muestran', async () => {
    vi.stubEnv('LOG_FILES', 'nginx=/var/log/nginx/error.log');
    const { id } = await add();
    expect((await call('GET', `/server/logs?server=${id}`)).body).toEqual({ sources: [], remote: true });
    expect((await call('GET', `/server/logs/1?server=${id}`)).status).toBe(404);
  });

  it('avisa de los problemas de cada servidor con su nombre', async () => {
    const send = vi.fn().mockResolvedValue();
    setAlertMonitor(new AlertMonitor({ channels: [{ name: 'telegram', target: 'chat 1', send }], fetchDomains: vi.fn() }));
    await add();
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][0].text).toContain('EDF Dashboard · otro.test');
    expect(send.mock.calls[0][0].text).toContain('Disco al 95 %');
    const { body } = await call('GET', '/alerts');
    expect(body.active).toEqual([expect.objectContaining({ key: 'disk', host: 'otro.test' })]);
    expect(body.history[0]).toMatchObject({ host: 'otro.test', kind: 'alert' });
  });
});
