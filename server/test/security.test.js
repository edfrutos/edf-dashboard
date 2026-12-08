import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { basicAuth, resolveListenConfig } from '../security.js';

const ENV_KEYS = ['DASHBOARD_USER', 'DASHBOARD_PASSWORD', 'HOST', 'TLS_CERT_FILE', 'TLS_KEY_FILE'];

function basic(user, password) {
  return `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;
}

/** Ejecuta el middleware con una petición mínima y devuelve si dejó pasar y qué respondió. */
function run(middleware, { path: reqPath = '/api/domains', authorization } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const next = vi.fn();
  middleware({ path: reqPath, headers: authorization ? { authorization } : {} }, res, next);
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

    it('/api/health es público', () => {
      expect(run(basicAuth(), { path: '/api/health' }).passed).toBe(true);
    });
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
