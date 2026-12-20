/**
 * Canales por los que salen los avisos. Cada uno se activa con sus variables de entorno:
 * - Telegram: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (un bot propio creado con @BotFather).
 * - Correo: ALERT_EMAIL_TO; por defecto sale por el Postfix local de Plesk (localhost:25, sin
 *   contraseña). SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER y SMTP_PASSWORD para otro servidor.
 * Los secretos (token, contraseña) nunca salen en los mensajes de error ni en /api/alerts.
 */
import os from 'os';

const SEND_TIMEOUT_MS = 15_000;
const isLocalHost = (host) => ['localhost', '127.0.0.1', '::1'].includes(String(host).toLowerCase());

/** Quita de un mensaje de error cualquier secreto que pudiera contener (p. ej. una URL con el token) */
function scrub(message, secrets) {
  let out = String(message ?? 'error desconocido');
  for (const s of secrets) if (s) out = out.split(s).join('***');
  return out;
}

/**
 * Telegram convierte en enlace cualquier texto con forma de dominio, y el nombre del servidor no tiene
 * por qué abrir nada. Marcado como código no se enlaza. Los offsets van en UTF-16, como los de JS.
 */
function plainHostname(text, hostname) {
  const offset = hostname ? text.indexOf(hostname) : -1;
  return offset < 0 ? {} : { entities: [{ type: 'code', offset, length: hostname.length }] };
}

export function telegramChannel(env = process.env, fetchImpl = globalThis.fetch) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return null;
  return {
    name: 'telegram',
    target: `chat ${chatId}`,
    async send({ text, hostname }) {
      const body = text.slice(0, 4000);
      try {
        const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // Texto plano: sin parse_mode no hay que escapar nada de lo que venga de Plesk
          body: JSON.stringify({ chat_id: chatId, text: body, disable_web_page_preview: true, ...plainHostname(body, hostname) }),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        const reply = await res.json().catch(() => null);
        if (!res.ok || reply?.ok === false) {
          throw new Error(`Telegram respondió ${res.status}${reply?.description ? `: ${reply.description}` : ''}`);
        }
      } catch (err) {
        throw new Error(scrub(err.message, [token]));
      }
    },
  };
}

export function emailChannel(env = process.env, createTransport = null) {
  const to = (env.ALERT_EMAIL_TO || '').trim();
  if (!to) return null;
  const host = (env.SMTP_HOST || 'localhost').trim();
  const secure = ['1', 'true', 'yes'].includes(String(env.SMTP_SECURE || '').toLowerCase());
  const port = Number(env.SMTP_PORT) || (secure ? 465 : isLocalHost(host) ? 25 : 587);
  const user = (env.SMTP_USER || '').trim();
  const password = env.SMTP_PASSWORD || '';
  const from = (env.ALERT_EMAIL_FROM || '').trim() || `EDF Dashboard <edf-dashboard@${os.hostname()}>`;
  return {
    name: 'email',
    target: to,
    async send({ subject, text }) {
      try {
        const factory = createTransport ?? (await import('nodemailer')).default.createTransport;
        const transport = factory({
          host,
          port,
          secure,
          ...(user ? { auth: { user, pass: password } } : {}),
          // En el propio servidor el correo no sale de la máquina: el certificado de Postfix es el del
          // hostname, no el de «localhost», y validarlo haría fallar el envío sin ganar seguridad
          ...(isLocalHost(host) ? { tls: { rejectUnauthorized: false } } : {}),
          connectionTimeout: SEND_TIMEOUT_MS,
          greetingTimeout: SEND_TIMEOUT_MS,
          socketTimeout: SEND_TIMEOUT_MS * 2,
        });
        await transport.sendMail({ from, to, subject, text });
      } catch (err) {
        throw new Error(scrub(err.message, [password]));
      }
    },
  };
}

/** Canales configurados, en orden fijo */
export function getChannels(env = process.env) {
  return [telegramChannel(env), emailChannel(env)].filter(Boolean);
}

/**
 * Envía el mensaje por todos los canales a la vez; uno que falle no impide los demás.
 * @returns {Promise<Array<{channel: string, ok: boolean, error?: string}>>}
 */
export async function sendToAll(channels, message) {
  const results = await Promise.allSettled(channels.map((c) => c.send(message)));
  return results.map((r, i) =>
    r.status === 'fulfilled'
      ? { channel: channels[i].name, ok: true }
      : { channel: channels[i].name, ok: false, error: r.reason?.message || String(r.reason) },
  );
}
