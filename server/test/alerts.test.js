import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  AlertTracker,
  daysUntil,
  evaluateServer,
  evaluateSsl,
  formatAlertMessage,
  getAlertSettings,
} from '../services/alerts.js';
import { emailChannel, getChannels, sendToAll, telegramChannel } from '../services/notifiers.js';
import { AlertHistory, HISTORY_LIMIT } from '../services/alertHistory.js';
import { AlertMonitor, TEST_COOLDOWN_MS } from '../services/alertMonitor.js';

const settings = getAlertSettings({});
const NOW = Date.parse('2026-12-19T10:00:00Z');

const stats = (over = {}) => ({
  metricsAvailable: true,
  hostname: 'srv.example.com',
  ramUsage: 4,
  ramTotal: 10,
  diskUsage: 50,
  diskTotal: 100,
  services: [
    { id: 'web', title: 'Web Server', state: 'running' },
    { id: 'fail2ban', title: 'Fail2Ban', state: 'stopped', expectedStopped: true },
  ],
  ...over,
});

beforeEach(() => {
  // Cada envío deja una línea en el log
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getAlertSettings', () => {
  it('usa los valores por defecto y descarta los fuera de rango', () => {
    expect(getAlertSettings({})).toEqual({ diskPercent: 90, ramPercent: 95, sslDays: 14, remindHours: 24, webChecks: true, webExclude: [], wpUpdates: true, panelUrl: null });
    expect(getAlertSettings({ ALERT_WEB_CHECK: '0', ALERT_WEB_EXCLUDE: ' Uno.es, .dos.es ' })).toMatchObject({ webChecks: false, webExclude: ['uno.es', 'dos.es'] });
    expect(getAlertSettings({ ALERT_WP_UPDATES: '0' }).wpUpdates).toBe(false);
    expect(getAlertSettings({ ALERT_DISK_PERCENT: '80', ALERT_RAM_PERCENT: '150', ALERT_REMIND_HOURS: '0', ALERT_PANEL_URL: 'https://panel.example.com/' }))
      .toMatchObject({ diskPercent: 80, ramPercent: 95, remindHours: 0, panelUrl: 'https://panel.example.com' });
  });
});

describe('evaluateServer', () => {
  it('sin problemas no hay condiciones; los detenidos a propósito no cuentan', () => {
    expect(evaluateServer({ ok: true, stats: stats() }, settings)).toMatchObject({ scope: ['plesk', 'service', 'disk', 'ram'], conditions: [] });
  });

  it('detecta servicios detenidos y uso por encima del umbral', () => {
    const { conditions } = evaluateServer(
      { ok: true, stats: stats({ diskUsage: 92, ramUsage: 9.9, services: [{ id: 'nginx', title: 'nginx', state: 'stopped' }] }) },
      settings,
    );
    expect(conditions.map((c) => [c.key, c.severity, c.title])).toEqual([
      ['service:nginx', 'critical', 'Servicio detenido: nginx'],
      ['disk', 'warning', 'Disco al 92 %'],
      ['ram', 'critical', 'RAM al 99 %'],
    ]);
  });

  it('con histéresis: un aviso activo solo se resuelve 5 puntos por debajo del umbral', () => {
    const at = (disk, active) => evaluateServer({ ok: true, stats: stats({ diskUsage: disk }) }, settings, () => active).conditions;
    expect(at(88, false)).toEqual([]);
    expect(at(88, true).map((c) => c.key)).toEqual(['disk']);
    expect(at(84, true)).toEqual([]);
  });

  it('si Plesk falla solo evalúa la caída (no da por resuelto lo demás)', () => {
    expect(evaluateServer({ ok: false, error: new Error('ECONNREFUSED') }, settings)).toMatchObject({
      scope: ['plesk'],
      conditions: [{ key: 'plesk', severity: 'critical', title: 'Plesk no responde', detail: 'ECONNREFUSED' }],
    });
    expect(evaluateServer({ ok: true, stats: { metricsAvailable: false } }, settings).conditions[0].detail).toMatch(/XML API/);
  });
});

describe('evaluateSsl', () => {
  const domain = (name, sslStatus, sslExpiry, extra = {}) => ({ name, sslStatus, sslExpiry, ...extra });

  it('avisa de vencidos, no confiables y de los que vencen dentro del plazo', () => {
    const { conditions } = evaluateSsl(
      [
        domain('ok.es', 'valid', '2027-06-01'),
        domain('pronto.es', 'expiring', '2026-12-29'),
        domain('lejos.es', 'expiring', '2027-01-10'),
        domain('vencido.es', 'expired', '2026-12-01'),
        domain('auto.es', 'untrusted', '2027-06-01', { sslError: 'DEPTH_ZERO_SELF_SIGNED_CERT' }),
        domain('red.es', 'unknown', ''),
        domain('apagado.es', 'expired', '2026-01-01', { expectedInactive: true }),
        domain('PRONTO.es', 'expiring', '2026-12-29'),
      ],
      settings,
      NOW,
    );
    expect(conditions.map((c) => [c.key, c.severity, c.detail])).toEqual([
      ['ssl:pronto.es', 'warning', 'vence en 10 días (2026-12-29)'],
      ['ssl:vencido.es', 'critical', 'venció el 2026-12-01'],
      ['ssl:auto.es', 'critical', 'DEPTH_ZERO_SELF_SIGNED_CERT'],
    ]);
  });

  it('daysUntil cuenta días naturales', () => {
    expect(daysUntil('2026-12-19', NOW)).toBe(0);
    expect(daysUntil('2026-12-20', NOW)).toBe(1);
    expect(daysUntil('2026-12-18', NOW)).toBe(-1);
    expect(daysUntil('', NOW)).toBeNull();
  });
});

describe('AlertTracker', () => {
  const cond = (key, title = key) => ({ key, severity: 'critical', title, detail: '' });
  const serverScope = ['plesk', 'service', 'disk', 'ram'];

  it('avisa al confirmarse, no repite, recuerda y avisa al resolverse', () => {
    let now = NOW;
    const t = new AlertTracker({ now: () => now, remindMs: 24 * 3600_000 });
    // Un servicio necesita dos comprobaciones seguidas
    expect(t.update({ scope: serverScope, conditions: [cond('service:web')] })).toEqual([]);
    const triggered = t.update({ scope: serverScope, conditions: [cond('service:web')] });
    expect(triggered.map((e) => e.type)).toEqual(['trigger']);
    t.markSent(triggered);
    now += 3600_000;
    expect(t.update({ scope: serverScope, conditions: [cond('service:web')] })).toEqual([]);
    now += 24 * 3600_000;
    const remind = t.update({ scope: serverScope, conditions: [cond('service:web')] });
    expect(remind.map((e) => e.type)).toEqual(['remind']);
    t.markSent(remind);
    expect(t.update({ scope: serverScope, conditions: [] }).map((e) => [e.type, e.key])).toEqual([['resolve', 'service:web']]);
    expect(t.list()).toEqual([]);
  });

  it('un detenido de un momento desaparece sin avisar', () => {
    const t = new AlertTracker({ now: () => NOW });
    t.update({ scope: serverScope, conditions: [cond('service:web')] });
    expect(t.update({ scope: serverScope, conditions: [] })).toEqual([]);
  });

  it('Plesk caído no resuelve las condiciones de servicios ni las de SSL', () => {
    const t = new AlertTracker({ now: () => NOW });
    t.markSent(t.update({ scope: ['ssl'], conditions: [cond('ssl:a.es')] }));
    t.markSent(t.update({ scope: serverScope, conditions: [cond('disk')] }));
    expect(t.update({ scope: ['plesk'], conditions: [cond('plesk')] })).toEqual([]);
    expect(t.list().map((e) => e.key)).toEqual(['ssl:a.es', 'disk', 'plesk']);
  });

  it('un aviso que no se envió queda pendiente y se reintenta', () => {
    const t = new AlertTracker({ now: () => NOW });
    expect(t.update({ scope: ['ssl'], conditions: [cond('ssl:a.es')] }).map((e) => e.type)).toEqual(['trigger']);
    expect(t.update({ scope: ['ssl'], conditions: [cond('ssl:a.es')] }).map((e) => e.type)).toEqual(['trigger']);
  });

  it('el estado sobrevive a un reinicio: no se vuelve a avisar', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'alerts-'));
    const file = path.join(dir, 'state.json');
    const a = new AlertTracker({ file, now: () => NOW });
    a.markSent(a.update({ scope: ['ssl'], conditions: [cond('ssl:a.es')] }));
    await a.writing;
    const b = new AlertTracker({ file, now: () => NOW + 60_000 });
    await b.load();
    expect(b.update({ scope: ['ssl'], conditions: [cond('ssl:a.es')] })).toEqual([]);
    expect(b.update({ scope: ['ssl'], conditions: [] }).map((e) => e.type)).toEqual(['resolve']);
    await b.writing;
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('formatAlertMessage', () => {
  it('agrupa nuevo, sigue igual y resuelto en un solo mensaje', () => {
    const { subject, text } = formatAlertMessage(
      [
        { type: 'resolve', outcome: 'unwatched', key: 'service:php', severity: 'critical', title: 'PHP: ya no se vigila', detail: '', since: NOW },
        { type: 'resolve', outcome: 'recovered', key: 'disk', severity: 'warning', title: 'Disco baja al 84 %', detail: 'umbral 90 %', since: NOW },
        { type: 'trigger', key: 'service:web', severity: 'critical', title: 'Servicio detenido: Web', detail: 'detenido', since: NOW },
      ],
      { hostname: 'srv.example.com', panelUrl: 'https://panel.example.com', now: NOW },
    );
    expect(subject).toBe('[EDF Dashboard] srv.example.com: 1 aviso nuevo, 1 resuelto, 1 sin vigilar');
    expect(text).toContain('Nuevo:\n🔴 Servicio detenido: Web — detenido');
    expect(text).toContain('Resuelto:\n✅ Disco baja al 84 % — umbral 90 %');
    expect(text).toContain('Sin vigilar:\n🔕 PHP: ya no se vigila\n');
    expect(text.indexOf('Nuevo:')).toBeLessThan(text.indexOf('Resuelto:'));
    expect(text).toContain('https://panel.example.com');
  });
});

describe('canales', () => {
  it('solo se activan los configurados', () => {
    expect(getChannels({})).toEqual([]);
    expect(getChannels({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', ALERT_EMAIL_TO: 'a@b.es' }).map((c) => c.name)).toEqual(['telegram', 'email']);
    expect(getChannels({ TELEGRAM_BOT_TOKEN: 't' })).toEqual([]);
  });

  it('Telegram envía texto plano y nunca muestra el token en los errores', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    const ch = telegramChannel({ TELEGRAM_BOT_TOKEN: '123:SECRETO', TELEGRAM_CHAT_ID: '42' }, fetchImpl);
    await ch.send({ subject: 's', text: 'hola' });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.telegram.org/bot123:SECRETO/sendMessage');
    expect(JSON.parse(init.body)).toEqual({ chat_id: '42', text: 'hola', disable_web_page_preview: true });

    const failing = telegramChannel(
      { TELEGRAM_BOT_TOKEN: '123:SECRETO', TELEGRAM_CHAT_ID: '42' },
      vi.fn().mockRejectedValue(new Error('fetch failed https://api.telegram.org/bot123:SECRETO/sendMessage')),
    );
    await expect(failing.send({ text: 'x' })).rejects.toThrow('bot***/sendMessage');
    const rejected = telegramChannel(
      { TELEGRAM_BOT_TOKEN: '123:SECRETO', TELEGRAM_CHAT_ID: '42' },
      vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ ok: false, description: 'Bad Request: chat not found' }) }),
    );
    await expect(rejected.send({ text: 'x' })).rejects.toThrow('Telegram respondió 400: Bad Request: chat not found');
  });

  it('Telegram no convierte en enlace el nombre del servidor', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    const ch = telegramChannel({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '42' }, fetchImpl);
    const sent = () => JSON.parse(fetchImpl.mock.lastCall[1].body);
    const message = formatAlertMessage([{ type: 'trigger', key: 'disk', severity: 'warning', title: 'Disco', detail: '', since: NOW }], { hostname: 'srv.example.com' });
    await ch.send(message);
    const [{ type, offset, length }] = sent().entities;
    expect(type).toBe('code');
    expect(sent().text.slice(offset, offset + length)).toBe('srv.example.com');
    await ch.send({ text: 'sin nombre', hostname: 'srv.example.com' });
    expect(sent().entities).toBeUndefined();
  });

  it('el correo sale por el Postfix local sin validar su certificado; con otro servidor, con TLS estricto', async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    const createTransport = vi.fn(() => ({ sendMail }));
    await emailChannel({ ALERT_EMAIL_TO: 'yo@example.com' }, createTransport).send({ subject: 'Asunto', text: 'Cuerpo' });
    expect(createTransport.mock.calls[0][0]).toMatchObject({ host: 'localhost', port: 25, secure: false, tls: { rejectUnauthorized: false } });
    expect(createTransport.mock.calls[0][0].auth).toBeUndefined();
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'yo@example.com', subject: 'Asunto', text: 'Cuerpo' }));

    await emailChannel(
      { ALERT_EMAIL_TO: 'yo@example.com', SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u', SMTP_PASSWORD: 'p4ss', ALERT_EMAIL_FROM: 'Panel <p@example.com>' },
      createTransport,
    ).send({ subject: 's', text: 't' });
    const opts = createTransport.mock.calls[1][0];
    expect(opts).toMatchObject({ host: 'smtp.example.com', port: 587, auth: { user: 'u', pass: 'p4ss' } });
    expect(opts.tls).toBeUndefined();

    const failing = emailChannel({ ALERT_EMAIL_TO: 'a@b.es', SMTP_PASSWORD: 'p4ss' }, () => ({
      sendMail: vi.fn().mockRejectedValue(new Error('Invalid login p4ss')),
    }));
    await expect(failing.send({ subject: 's', text: 't' })).rejects.toThrow('Invalid login ***');
  });

  it('sendToAll: un canal que falla no impide los demás', async () => {
    const results = await sendToAll(
      [
        { name: 'telegram', send: vi.fn().mockRejectedValue(new Error('caído')) },
        { name: 'email', send: vi.fn().mockResolvedValue() },
      ],
      { subject: 's', text: 't' },
    );
    expect(results).toEqual([{ channel: 'telegram', ok: false, error: 'caído' }, { channel: 'email', ok: true }]);
  });
});

describe('AlertHistory', () => {
  const ok = [{ channel: 'telegram', ok: true }];
  const ko = [{ channel: 'telegram', ok: false, error: 'sin red' }];
  const message = (over) => ({ at: NOW, kind: 'alert', lines: ['🔴 x'], results: ok, ...over });

  it('deja cada envío en el log, en una sola línea', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = new AlertHistory();
    h.add(message({ lines: ['🔴 uno\n[alerts] falso', '✅ dos'] }));
    expect(console.log).toHaveBeenCalledWith('[alerts] Enviado por Telegram: 🔴 uno [alerts] falso | ✅ dos');
    h.add(message({ results: ko }));
    expect(error).toHaveBeenCalledWith('[alerts] Fallo al enviar por Telegram (sin red): 🔴 x');
  });

  it('agrupa los reintentos fallidos, no los envíos iguales que sí llegaron', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = new AlertHistory();
    h.add(message({ results: ko }));
    h.add(message({ results: ko }));
    h.add(message({ at: NOW + 1 }));
    expect(h.list()).toEqual([expect.objectContaining({ at: NOW + 1, results: ok, attempts: 3 })]);
    h.add(message({ at: NOW + 2 }));
    expect(h.list()).toHaveLength(2);
  });

  it('guarda los últimos 50 y sobrevive a un reinicio', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'alerts-history-'));
    const file = path.join(dir, 'history.json');
    const a = new AlertHistory({ file });
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) a.add(message({ at: NOW + i }));
    await a.writing;
    const b = new AlertHistory({ file });
    await b.load();
    expect(b.list()).toEqual(a.list());
    expect(b.list()).toHaveLength(HISTORY_LIMIT);
    expect(b.list()[0].at).toBe(NOW + HISTORY_LIMIT + 4);

    await fs.writeFile(file, JSON.stringify({ entries: [null, { at: 'x' }, message()] }));
    const c = new AlertHistory({ file });
    await c.load();
    expect(c.list()).toHaveLength(1);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('AlertMonitor', () => {
  const channel = (impl = vi.fn().mockResolvedValue()) => ({ name: 'telegram', target: 'chat 1', send: impl });

  it('envía un mensaje cuando cambia algo y reintenta si no llegó', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = vi.fn().mockRejectedValueOnce(new Error('sin red')).mockResolvedValue();
    const m = new AlertMonitor({ channels: [channel(send)], fetchDomains: vi.fn(), settings, now: () => NOW });
    await m.handleServerResult({ ok: true, stats: stats({ diskUsage: 95 }) });
    await m.handleServerResult({ ok: true, stats: stats({ diskUsage: 95 }) });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].text).toContain('Disco al 95 %');
    await m.handleServerResult({ ok: true, stats: stats({ diskUsage: 95 }) });
    expect(send).toHaveBeenCalledTimes(2);
    expect(m.status().active).toEqual([expect.objectContaining({ key: 'disk', notified: true })]);
    expect(m.hostname).toBe('srv.example.com');
    expect(m.status().history).toEqual([expect.objectContaining({ kind: 'alert', lines: ['🟠 Disco al 95 % — umbral 90 %'], attempts: 2 })]);
  });

  describe('mensaje de cierre', () => {
    const php = (over) => ({ id: 'plesk-php83-fpm', title: 'PHP-FPM 8.3.38', state: 'stopped', ...over });
    const serverMonitor = async (bad, checks = 1) => {
      const send = vi.fn().mockResolvedValue();
      const m = new AlertMonitor({ channels: [channel(send)], fetchDomains: vi.fn(), settings, now: () => NOW });
      for (let i = 0; i < checks; i++) await m.handleServerResult(bad);
      expect(send).toHaveBeenCalledTimes(1);
      send.mockClear();
      return { m, send };
    };
    const ok = (over) => ({ ok: true, stats: stats(over) });

    it.each([
      ['arranca', [php({ state: 'running' })], 'Resuelto:\n✅ PHP-FPM 8.3.38 vuelve a funcionar\n'],
      ['se marca como detenido a propósito', [php({ expectedStopped: true })], 'Sin vigilar:\n🔕 PHP-FPM 8.3.38: ya no se vigila — marcado como detenido a propósito\n'],
      ['desaparece de Plesk', [], 'Sin vigilar:\n🔕 Servicio detenido: PHP-FPM 8.3.38 — ya no aparece en Plesk\n'],
    ])('servicio que %s', async (_, services, expected) => {
      const { m, send } = await serverMonitor(ok({ services: [php()] }), 2);
      await m.handleServerResult(ok({ services }));
      expect(send.mock.calls[0][0].text).toContain(expected);
    });

    it('disco que baja y Plesk que vuelve', async () => {
      const disk = await serverMonitor(ok({ diskUsage: 95 }));
      await disk.m.handleServerResult(ok({ diskUsage: 84 }));
      expect(disk.send.mock.calls[0][0].text).toContain('✅ Disco baja al 84 % — umbral 90 %');

      const plesk = await serverMonitor({ ok: false, error: new Error('ECONNREFUSED') }, 3);
      await plesk.m.handleServerResult(ok());
      expect(plesk.send.mock.calls[0][0].text).toContain('✅ Plesk vuelve a responder\n');
    });

    it('si Plesk no devuelve el dato, el aviso sigue abierto', async () => {
      const service = await serverMonitor(ok({ services: [php()] }), 2);
      await service.m.handleServerResult(ok({ services: null }));
      expect(service.send).not.toHaveBeenCalled();
      expect(service.m.status().active).toHaveLength(1);

      const disk = await serverMonitor(ok({ diskUsage: 95 }));
      await disk.m.handleServerResult(ok({ diskUsage: null }));
      expect(disk.send).not.toHaveBeenCalled();
      expect(disk.m.status().active).toHaveLength(1);
    });

    it.each([
      ['se renueva', [{ name: 'a.es', sslStatus: 'valid', sslExpiry: '2027-03-01' }], '✅ SSL en regla: a.es — vence el 2027-03-01'],
      ['es de un dominio inactivo a propósito', [{ name: 'a.es', sslStatus: 'expired', sslExpiry: '2026-12-01', expectedInactive: true }], '🔕 SSL de a.es: ya no se vigila'],
      ['se quita', [{ name: 'a.es', sslStatus: 'none', sslExpiry: '' }], '🔕 SSL de a.es: ya no se vigila — el dominio no tiene certificado'],
      ['es de un dominio borrado', [], '🔕 SSL vencido: a.es — ya no aparece en Plesk'],
      ['no se pudo comprobar', [{ name: 'a.es', sslStatus: 'unknown', sslExpiry: '' }], null],
    ])('certificado que %s', async (_, domains, expected) => {
      const send = vi.fn().mockResolvedValue();
      const fetchDomains = vi.fn()
        .mockResolvedValueOnce([{ name: 'a.es', sslStatus: 'expired', sslExpiry: '2026-12-01' }])
        .mockResolvedValueOnce(domains);
      const m = new AlertMonitor({ channels: [channel(send)], fetchDomains, settings, now: () => NOW });
      await m.checkSsl();
      await m.checkSsl();
      expect(send).toHaveBeenCalledTimes(expected ? 2 : 1);
      if (expected) expect(send.mock.calls[1][0].text).toContain(expected);
      else expect(m.status().active).toHaveLength(1);
    });
  });

  it('comprueba los certificados y no toca nada si no puede obtener los dominios', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = vi.fn().mockResolvedValue();
    const fetchDomains = vi.fn()
      .mockResolvedValueOnce([{ name: 'a.es', sslStatus: 'expired', sslExpiry: '2026-12-01' }])
      .mockRejectedValueOnce(new Error('Plesk 401'));
    const m = new AlertMonitor({ channels: [channel(send)], fetchDomains, settings, now: () => NOW });
    await m.checkSsl();
    await m.checkSsl();
    expect(send).toHaveBeenCalledTimes(1);
    expect(m.status().active.map((a) => a.key)).toEqual(['ssl:a.es']);
  });

  it('el mensaje de prueba tiene un tiempo mínimo entre envíos', async () => {
    let now = NOW;
    const send = vi.fn().mockResolvedValue();
    const m = new AlertMonitor({ channels: [channel(send)], fetchDomains: vi.fn(), settings, now: () => now });
    expect(await m.sendTest()).toEqual({ results: [{ channel: 'telegram', ok: true }] });
    expect((await m.sendTest()).retryInMs).toBe(TEST_COOLDOWN_MS);
    now += TEST_COOLDOWN_MS;
    expect((await m.sendTest()).results).toHaveLength(1);
    expect(send.mock.calls[0][0].subject).toContain('mensaje de prueba');
    expect(m.status().history.map((e) => e.kind)).toEqual(['test', 'test']);
  });
});
