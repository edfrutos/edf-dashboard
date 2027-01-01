import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { logout } from '../logout.js';
import { basicAuth } from '../security.js';

const ID = 'abcdef0123456789';
const authorization = `Basic ${Buffer.from('admin:secreta').toString('base64')}`;
let server;

async function start() {
  const app = express();
  app.use(basicAuth());
  app.get('/api/logout', logout);
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
}
const get = (query, headers = {}) =>
  fetch(`http://127.0.0.1:${server.address().port}/api/logout${query}`, { headers, redirect: 'manual' });

beforeEach(() => {
  vi.stubEnv('DASHBOARD_USER', 'admin');
  vi.stubEnv('DASHBOARD_PASSWORD', 'secreta');
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  vi.unstubAllEnvs();
});

describe('GET /api/logout', () => {
  it('rechaza una vez la contraseña buena y, al volver a escribirla, entra en el panel', async () => {
    await start();
    const first = await get(`?id=${ID}`, { authorization });
    expect(first.status).toBe(401);
    expect(first.headers.get('www-authenticate')).toMatch(/^Basic realm=/);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(await first.text()).toContain('Sesión cerrada');
    const cookie = first.headers.get('set-cookie').split(';')[0];

    const again = await get(`?id=${ID}`, { authorization, cookie });
    expect(again.status).toBe(303);
    expect(again.headers.get('location')).toBe('/');

    // Otro cierre de sesión no se da por hecho con la cookie del anterior
    expect((await get('?id=otro-identificador', { authorization, cookie })).status).toBe(401);
  });

  it('con la cookie pero sin contraseña no deja pasar', async () => {
    await start();
    expect((await get(`?id=${ID}`, { cookie: `edf_logout=${ID}` })).status).toBe(401);
  });

  it('no acepta un identificador que no lo sea', async () => {
    await start();
    expect((await get('?id=%3Cscript%3E', { authorization })).status).toBe(400);
    expect((await get('', { authorization })).status).toBe(400);
  });

  it('sin contraseña configurada explica que no hay sesión', async () => {
    vi.stubEnv('DASHBOARD_USER', '');
    await start();
    const res = await get(`?id=${ID}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('no tiene contraseña configurada');
  });
});
