/**
 * Acceso al proxy: autenticación HTTP Basic, dirección de escucha y TLS.
 *
 * - DASHBOARD_USER + DASHBOARD_PASSWORD: si están definidas, todas las rutas
 *   (API y frontend) exigen esas credenciales, salvo /api/health. Varias contraseñas
 *   incorrectas seguidas bloquean la IP un rato (loginThrottle.js).
 * - HOST: interfaz de escucha. Por defecto 127.0.0.1 (solo este equipo).
 * - Fuera de loopback (HOST=0.0.0.0, una IP de LAN…) son obligatorias las
 *   credenciales Y TLS (TLS_CERT_FILE + TLS_KEY_FILE): Basic por HTTP en claro
 *   expondría la contraseña. Sin ambas cosas el servidor no arranca.
 *   Alternativa: dejar HOST en loopback y publicar detrás de un proxy HTTPS.
 */
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import { LoginThrottle, clientIp } from './loginThrottle.js';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const PUBLIC_PATHS = new Set(['/api/health']);
export const AUTH_CHALLENGE = 'Basic realm="EDF Dashboard", charset="UTF-8"';

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

/** Comparación en tiempo constante (se comparan hashes para igualar longitudes). */
function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function getCredentials() {
  const user = process.env.DASHBOARD_USER;
  const password = process.env.DASHBOARD_PASSWORD;
  if (!user || !password) return null;
  return { user, password };
}

/** ¿El panel pide contraseña? */
export const authEnabled = () => getCredentials() !== null;

function fail(logPrefix, message) {
  console.error(`${logPrefix} ${message}`);
  process.exit(1);
}

/** Lee TLS_CERT_FILE/TLS_KEY_FILE. Devuelve null si no están configurados. */
function loadTlsOptions(logPrefix) {
  const certFile = process.env.TLS_CERT_FILE;
  const keyFile = process.env.TLS_KEY_FILE;
  if (!certFile && !keyFile) return null;
  if (!certFile || !keyFile) fail(logPrefix, 'Define TLS_CERT_FILE y TLS_KEY_FILE juntos.');
  try {
    return { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) };
  } catch (err) {
    fail(logPrefix, `No se pudo leer el certificado TLS: ${err.message}`);
  }
}

/**
 * Valida la configuración de acceso y devuelve { host, tls }.
 * Termina el proceso si el panel quedaría expuesto en la red sin autenticación o sin TLS.
 */
export function resolveListenConfig(logPrefix = '[edf-dashboard]') {
  const host = (process.env.HOST || '127.0.0.1').trim();
  const credentials = getCredentials();
  const tls = loadTlsOptions(logPrefix);

  if (!LOOPBACK_HOSTS.has(host)) {
    if (!credentials) {
      fail(logPrefix, `HOST=${host} expone el panel en la red. Define DASHBOARD_USER y DASHBOARD_PASSWORD, o quita HOST para escuchar solo en local.`);
    }
    if (!tls) {
      fail(logPrefix, `HOST=${host} exige TLS (las credenciales Basic viajarían en claro por HTTP). Define TLS_CERT_FILE y TLS_KEY_FILE, o deja HOST en local y publica detrás de un proxy HTTPS.`);
    }
  }

  if (!credentials) {
    console.warn(`${logPrefix} Sin DASHBOARD_USER/DASHBOARD_PASSWORD: acceso sin autenticación, solo desde ${host}.`);
  }

  return { host, tls };
}

/** Crea el servidor HTTP o HTTPS para la app y empieza a escuchar. */
export function listen(app, { port, host, tls }, onListening) {
  const server = tls ? https.createServer(tls, app) : http.createServer(app);
  server.listen(port, host, () => onListening?.(tls ? 'https' : 'http'));
  return server;
}

/** Middleware de autenticación HTTP Basic. Sin credenciales configuradas no hace nada. */
export function basicAuth({ throttle = new LoginThrottle() } = {}) {
  const credentials = getCredentials();
  if (!credentials) return (_req, _res, next) => next();

  const tooMany = (res, ms) => {
    const message = `Demasiados intentos fallidos. Prueba de nuevo en ${Math.ceil(ms / 60_000)} min.`;
    res.set('Retry-After', String(Math.ceil(ms / 1000)));
    res.status(429).json({ error: 'Too many requests', message });
  };

  return (req, res, next) => {
    if (PUBLIC_PATHS.has(req.path)) return next();

    const ip = clientIp(req);
    const blocked = throttle.blockedFor(ip);
    if (blocked > 0) return tooMany(res, blocked);

    const header = req.headers.authorization || '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const sep = decoded.indexOf(':');
      if (sep !== -1) {
        const user = decoded.slice(0, sep);
        const password = decoded.slice(sep + 1);
        // Evaluar ambas comparaciones siempre (sin cortocircuito)
        const userOk = safeEqual(user, credentials.user);
        const passwordOk = safeEqual(password, credentials.password);
        if (userOk && passwordOk) return next();
        const ms = throttle.fail(ip, decoded);
        if (ms > 0) return tooMany(res, ms);
      }
    }

    res.set('WWW-Authenticate', AUTH_CHALLENGE);
    res.status(401).json({ error: 'Autenticación requerida', message: 'Autenticación requerida' });
  };
}
