/**
 * Acceso al proxy: autenticación HTTP Basic y dirección de escucha.
 *
 * - DASHBOARD_USER + DASHBOARD_PASSWORD: si están definidas, todas las rutas
 *   (API y frontend) exigen esas credenciales, salvo /api/health.
 * - HOST: interfaz de escucha. Por defecto 127.0.0.1 (solo este equipo).
 *   Para exponer el panel en la red (HOST=0.0.0.0, una IP de LAN…) las
 *   credenciales son obligatorias: sin ellas el servidor no arranca.
 */
import crypto from 'crypto';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const PUBLIC_PATHS = new Set(['/api/health']);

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

/**
 * Devuelve la dirección de escucha o termina el proceso si la configuración
 * expondría el panel en la red sin autenticación.
 */
export function resolveListenHost(logPrefix = '[edf-dashboard]') {
  const host = (process.env.HOST || '127.0.0.1').trim();
  const credentials = getCredentials();

  if (!LOOPBACK_HOSTS.has(host) && !credentials) {
    console.error(
      `${logPrefix} HOST=${host} expone el panel en la red. ` +
        'Define DASHBOARD_USER y DASHBOARD_PASSWORD en .env o quita HOST para escuchar solo en local.'
    );
    process.exit(1);
  }

  if (!credentials) {
    console.warn(
      `${logPrefix} Sin DASHBOARD_USER/DASHBOARD_PASSWORD: acceso sin autenticación, solo desde ${host}.`
    );
  }

  return host;
}

/** Middleware de autenticación HTTP Basic. Sin credenciales configuradas no hace nada. */
export function basicAuth() {
  const credentials = getCredentials();
  if (!credentials) return (_req, _res, next) => next();

  return (req, res, next) => {
    if (PUBLIC_PATHS.has(req.path)) return next();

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
      }
    }

    res.set('WWW-Authenticate', 'Basic realm="EDF Dashboard", charset="UTF-8"');
    res.status(401).json({ error: 'Autenticación requerida', message: 'Autenticación requerida' });
  };
}
