/**
 * Freno a la fuerza bruta contra la contraseña del panel: tras MAX_FAILURES contraseñas distintas
 * fallidas desde una IP en WINDOW_MS, esa IP queda bloqueada BLOCK_MS (también con la contraseña
 * buena: si no, el bloqueo no impediría seguir probando). Vive en memoria: reiniciar lo borra.
 */
import crypto from 'crypto';
import net from 'net';

export const MAX_FAILURES = 10;
export const WINDOW_MS = 15 * 60 * 1000;
export const BLOCK_MS = 15 * 60 * 1000;
/** Tope de IP recordadas: un ataque desde muchas no debe llenar la memoria */
export const MAX_TRACKED = 5000;

const normalizeIp = (value) => {
  const ip = String(value ?? '').trim().replace(/^::ffff:/i, '');
  return net.isIP(ip) ? ip.toLowerCase() : null;
};
const isLoopback = (ip) => ip === '::1' || ip.startsWith('127.');

/**
 * IP del cliente. X-Forwarded-For solo se cree si la conexión viene de este equipo (el nginx de
 * delante), y se lee desde el final: nginx añade ahí la IP real; lo anterior lo escribe el cliente.
 */
export function clientIp(req) {
  const peer = normalizeIp(req.socket?.remoteAddress);
  if (!peer) return 'desconocida';
  if (!isLoopback(peer)) return peer;
  const hops = String(req.headers['x-forwarded-for'] ?? '').split(',').reverse();
  for (const hop of hops) {
    const ip = normalizeIp(hop);
    if (!ip) break;
    if (!isLoopback(ip)) return ip;
  }
  return peer;
}

/** En IPv6 un cliente suele tener un /64 entero: se cuenta por red, no por dirección */
function bucketOf(ip) {
  if (net.isIP(ip) !== 6) return ip;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

export class LoginThrottle {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.entries = new Map();
    // Las contraseñas probadas solo se guardan como HMAC con una clave que muere con el proceso
    this.key = crypto.randomBytes(32);
  }

  /** @returns {number} ms que quedan de bloqueo; 0 si la IP puede intentarlo */
  blockedFor(ip) {
    const entry = this.entries.get(bucketOf(ip));
    return Math.max(0, (entry?.blockedUntil ?? 0) - this.now());
  }

  /**
   * Anota un intento fallido. Repetir la misma contraseña no cuenta: no avanza en adivinarla, y un
   * navegador con la antigua guardada la manda en cada petición.
   * @returns {number} ms de bloqueo; 0 si aún no se ha llegado al límite
   */
  fail(ip, credentials) {
    const now = this.now();
    const bucket = bucketOf(ip);
    let entry = this.entries.get(bucket);
    if (!entry || this.expired(entry, now)) {
      this.entries.delete(bucket);
      this.makeRoom(now);
      entry = { since: now, tried: new Set(), blockedUntil: 0 };
      this.entries.set(bucket, entry);
    }
    entry.tried.add(crypto.createHmac('sha256', this.key).update(credentials).digest('base64'));
    if (entry.tried.size < MAX_FAILURES) return 0;
    entry.blockedUntil = now + BLOCK_MS;
    console.warn(`[auth] ${bucket} bloqueada ${BLOCK_MS / 60_000} min: ${MAX_FAILURES} contraseñas incorrectas`);
    return BLOCK_MS;
  }

  expired(entry, now) {
    return entry.blockedUntil ? entry.blockedUntil <= now : now - entry.since >= WINDOW_MS;
  }

  makeRoom(now) {
    if (this.entries.size < MAX_TRACKED) return;
    for (const [bucket, entry] of this.entries) if (this.expired(entry, now)) this.entries.delete(bucket);
    // Aún lleno: se olvida la más antigua
    if (this.entries.size >= MAX_TRACKED) this.entries.delete(this.entries.keys().next().value);
  }
}
