import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { BLOCK_MS, LoginThrottle, MAX_FAILURES, MAX_TRACKED, WINDOW_MS, clientIp } from '../loginThrottle.js';
import { basicAuth, resolveListenConfig } from '../security.js';

const ENV_KEYS = ['DASHBOARD_USER', 'DASHBOARD_PASSWORD', 'HOST', 'TLS_CERT_FILE', 'TLS_KEY_FILE'];

function basic(user, password) {
  return `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;
}

/** Ejecuta el middleware con una petición mínima y devuelve si dejó pasar y qué respondió. */
function run(middleware, { path: reqPath = '/api/domains', authorization, ip = '127.0.0.1', forwardedFor } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const next = vi.fn();
  const headers = { ...(authorization && { authorization }), ...(forwardedFor && { 'x-forwarded-for': forwardedFor }) };
  middleware({ path: reqPath, headers, socket: { remoteAddress: ip } }, res, next);
  return { passed: next.mock.calls.length === 1, res };
}

beforeEach(() => {
  for (const key of ENV_KEYS) vi.stubEnv(key, undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // process.exit terminaría el runner: lo convertimos en una excepción comprobable
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`process.exit(${code})`);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('basicAuth', () => {
  it('sin credenciales configuradas deja pasar todo', () => {
    expect(run(basicAuth()).passed).toBe(true);
  });

  describe('con credenciales', () => {
    beforeEach(() => {
      vi.stubEnv('DASHBOARD_USER', 'admin');
      vi.stubEnv('DASHBOARD_PASSWORD', 'se:cre:ta');
    });

    it('acepta usuario y contraseña correctos (la contraseña puede contener «:»)', () => {
      expect(run(basicAuth(), { authorization: basic('admin', 'se:cre:ta') }).passed).toBe(true);
    });

    it.each([
      ['sin cabecera', undefined],
      ['contraseña incorrecta', basic('admin', 'otra')],
      ['usuario incorrecto', basic('root', 'se:cre:ta')],
      ['otro esquema', 'Bearer abc'],
      ['base64 sin «:»', `Basic ${Buffer.from('admin').toString('base64')}`],
      ['Basic sin valor', 'Basic'],
    ])('rechaza con 401: %s', (_, authorization) => {
      const { passed, res } = run(basicAuth(), { authorization });
      expect(passed).toBe(false);
      expect(res.statusCode).toBe(401);
      expect(res.headers['WWW-Authenticate']).toMatch(/^Basic realm=/);
    });

    describe('bloqueo por intentos fallidos', () => {
      let now;
      let auth;
      const good = basic('admin', 'se:cre:ta');
      const guess = (n, forwardedFor = '203.0.113.7') => run(auth, { authorization: basic('admin', `mala${n}`), forwardedFor }).res.statusCode;
      const statuses = (count, ...args) => Array.from({ length: count }, (_, i) => guess(i, ...args));
      beforeEach(() => {
        now = 1_000_000;
        auth = basicAuth({ throttle: new LoginThrottle({ now: () => now }) });
      });

      it('bloquea la IP, también con la contraseña buena, y la libera al pasar el plazo', () => {
        expect(statuses(MAX_FAILURES)).toEqual([...Array(MAX_FAILURES - 1).fill(401), 429]);
        const blocked = run(auth, { authorization: good, forwardedFor: '203.0.113.7' });
        expect(blocked.passed).toBe(false);
        expect(blocked.res.statusCode).toBe(429);
        expect(blocked.res.headers['Retry-After']).toBe(String(BLOCK_MS / 1000));
        expect(blocked.res.body.message).toContain('15 min');
        // El resto del mundo y la comprobación de salud siguen entrando
        expect(run(auth, { authorization: good, forwardedFor: '198.51.100.1' }).passed).toBe(true);
        expect(run(auth, { path: '/api/health', forwardedFor: '203.0.113.7' }).passed).toBe(true);
        now += BLOCK_MS;
        expect(run(auth, { authorization: good, forwardedFor: '203.0.113.7' }).passed).toBe(true);
      });

      it('no cuenta las peticiones sin contraseña ni la misma repetida', () => {
        for (let i = 0; i < MAX_FAILURES * 3; i++) {
          expect(run(auth, { forwardedFor: '203.0.113.7' }).res.statusCode).toBe(401);
          expect(guess('antigua')).toBe(401);
        }
        expect(run(auth, { authorization: good, forwardedFor: '203.0.113.7' }).passed).toBe(true);
      });

      it('los fallos caducan', () => {
        statuses(MAX_FAILURES - 1);
        now += WINDOW_MS;
        expect(guess('x')).toBe(401);
      });

      it('falsificar X-Forwarded-For no lo esquiva: cuenta la IP que añade nginx', () => {
        const codes = Array.from({ length: MAX_FAILURES }, (_, i) => guess(i, `10.0.0.${i}, 203.0.113.7`));
        expect(codes.at(-1)).toBe(429);
      });
    });

    it('/api/health es público', () => {
      expect(run(basicAuth(), { path: '/api/health' }).passed).toBe(true);
    });
  });
});

describe('clientIp', () => {
  const ip = (remoteAddress, forwarded) => clientIp({ socket: { remoteAddress }, headers: forwarded ? { 'x-forwarded-for': forwarded } : {} });

  it.each([
    ['conexión directa: la cabecera se ignora', '203.0.113.7', '1.2.3.4', '203.0.113.7'],
    ['detrás de nginx', '127.0.0.1', '203.0.113.7', '203.0.113.7'],
    ['IPv4 sobre IPv6', '::ffff:127.0.0.1', '::ffff:203.0.113.7', '203.0.113.7'],
    ['varios proxys locales', '::1', '1.2.3.4, 203.0.113.7, 127.0.0.1', '203.0.113.7'],
    ['túnel SSH, sin cabecera', '127.0.0.1', undefined, '127.0.0.1'],
    ['cabecera que no es una IP', '127.0.0.1', '1.2.3.4, basura\n[auth] falso', '127.0.0.1'],
  ])('%s', (_, peer, forwarded, expected) => {
    expect(ip(peer, forwarded)).toBe(expected);
  });
});

describe('LoginThrottle', () => {
  it('en IPv6 cuenta por red /64', () => {
    const t = new LoginThrottle();
    for (let i = 0; i < MAX_FAILURES; i++) t.fail(`2001:db8:0:1::${i}`, `x${i}`);
    expect(t.blockedFor('2001:db8:0:1:aaaa:bbbb:cccc:dddd')).toBeGreaterThan(0);
    expect(t.blockedFor('2001:db8:0:2::1')).toBe(0);
  });

  it('recuerda un número limitado de IP', () => {
    const t = new LoginThrottle();
    for (let i = 0; i < MAX_TRACKED + 10; i++) t.fail(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`, 'x');
    expect(t.entries.size).toBe(MAX_TRACKED);
  });
});

describe('resolveListenConfig', () => {
  let tmpDir;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edf-tls-'));
    fs.writeFileSync(path.join(tmpDir, 'cert.pem'), 'CERT');
    fs.writeFileSync(path.join(tmpDir, 'key.pem'), 'KEY');
  });
  afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const withTls = () => {
    vi.stubEnv('TLS_CERT_FILE', path.join(tmpDir, 'cert.pem'));
    vi.stubEnv('TLS_KEY_FILE', path.join(tmpDir, 'key.pem'));
  };
  const withCredentials = () => {
    vi.stubEnv('DASHBOARD_USER', 'admin');
    vi.stubEnv('DASHBOARD_PASSWORD', 'secreta');
  };

  it('por defecto escucha solo en 127.0.0.1 y sin TLS', () => {
    expect(resolveListenConfig()).toEqual({ host: '127.0.0.1', tls: null });
  });

  it('fuera de loopback sin credenciales no arranca', () => {
    vi.stubEnv('HOST', '0.0.0.0');
    withTls();
    expect(() => resolveListenConfig()).toThrow('process.exit(1)');
  });

  it('fuera de loopback sin TLS no arranca aunque haya credenciales', () => {
    vi.stubEnv('HOST', '0.0.0.0');
    withCredentials();
    expect(() => resolveListenConfig()).toThrow('process.exit(1)');
  });

  it('fuera de loopback con credenciales y TLS arranca con HTTPS', () => {
    vi.stubEnv('HOST', '192.168.1.10');
    withCredentials();
    withTls();
    const { host, tls } = resolveListenConfig();
    expect(host).toBe('192.168.1.10');
    expect(tls.cert.toString()).toBe('CERT');
    expect(tls.key.toString()).toBe('KEY');
  });

  it('exige TLS_CERT_FILE y TLS_KEY_FILE juntos', () => {
    vi.stubEnv('TLS_CERT_FILE', path.join(tmpDir, 'cert.pem'));
    expect(() => resolveListenConfig()).toThrow('process.exit(1)');
  });

  it('no arranca si el certificado no se puede leer', () => {
    vi.stubEnv('TLS_CERT_FILE', path.join(tmpDir, 'no-existe.pem'));
    vi.stubEnv('TLS_KEY_FILE', path.join(tmpDir, 'key.pem'));
    expect(() => resolveListenConfig()).toThrow('process.exit(1)');
  });
});
