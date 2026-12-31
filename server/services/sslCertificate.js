import net from 'net';
import tls from 'tls';
import { browserUrl } from './servers.js';

const SSL_CHECK_TIMEOUT = 8000;

/** Comprobación que no pudo completarse: estado desconocido, con la causa. */
const unknown = (error) => ({ status: 'unknown', expiry: '', error });

/**
 * Obtiene la información del certificado SSL conectando por HTTPS al dominio.
 * La API REST de Plesk no expone datos de certificados, así que usamos la conexión TLS real.
 * @param {string} hostname - Nombre del dominio (ej: ejemplo.com)
 * @param {number} [port] - 443, o el del panel de Plesk
 * Se conecta con rejectUnauthorized: false para poder leer también certificados
 * inválidos, pero comprueba socket.authorized: un certificado que no valida
 * (autofirmado, CA desconocida, nombre que no coincide…) se marca 'untrusted'.
 *
 * 'none' solo se usa cuando la conexión TLS se completa y no hay certificado.
 * Si la comprobación no puede completarse (timeout, DNS, conexión rechazada…) el
 * resultado es 'unknown' con la causa en `error`: no sabemos si hay certificado.
 * @returns {{ status: 'valid'|'expiring'|'expired'|'untrusted'|'unknown'|'none', expiry: string, error?: string }}
 */

export function getCertificateInfo(hostname, port = 443) {
  return new Promise((resolve) => {
    if (!hostname || typeof hostname !== 'string') {
      resolve({ status: 'none', expiry: '' });
      return;
    }
    const host = hostname.trim().toLowerCase();
    if (!host) {
      resolve({ status: 'none', expiry: '' });
      return;
    }

    const socket = tls.connect(
      port,
      host,
      {
        // El SNI no admite direcciones IP
        servername: net.isIP(host) ? '' : host,
        rejectUnauthorized: false,
        timeout: SSL_CHECK_TIMEOUT,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate(false);
          if (cert && cert.valid_to) {
            const expDate = new Date(cert.valid_to);
            if (isNaN(expDate.getTime())) {
              socket.destroy();
              resolve(unknown('INVALID_EXPIRY_DATE'));
              return;
            }
            const daysLeft = (expDate - new Date()) / (1000 * 60 * 60 * 24);
            // Caducado tiene prioridad (su authorizationError es CERT_HAS_EXPIRED);
            // cualquier otro fallo de validación hace el certificado no confiable.
            let status;
            if (daysLeft < 0) status = 'expired';
            else if (!socket.authorized) status = 'untrusted';
            else status = daysLeft <= 30 ? 'expiring' : 'valid';
            // Siempre YYYY-MM-DD para que el frontend parsee correctamente
            const expiryStr = expDate.toISOString().split('T')[0];
            const result = { status, expiry: expiryStr || '' };
            if (status === 'untrusted' && socket.authorizationError) {
              result.error = String(socket.authorizationError.code || socket.authorizationError);
            }
            socket.destroy();
            resolve(result);
          } else {
            socket.destroy();
            resolve({ status: 'none', expiry: '' });
          }
        } catch (err) {
          socket.destroy();
          resolve(unknown(err?.code || 'CHECK_FAILED'));
        }
      }
    );

    socket.on('error', (err) => {
      try {
        socket.destroy();
      } catch {}
      resolve(unknown(err?.code || 'CONNECTION_ERROR'));
    });

    socket.setTimeout(SSL_CHECK_TIMEOUT, () => {
      try {
        socket.destroy();
      } catch {}
      resolve(unknown('TIMEOUT'));
    });
  });
}

/**
 * Obtiene la info SSL de varios dominios en paralelo (con límite de concurrencia).
 * @param {string[]} hostnames - Lista de dominios
 * @param {number} concurrency - Máximo de conexiones simultáneas (default 5)
 * @returns {Promise<Map<string, { status: string, expiry: string }>>}
 */
export async function getCertificatesForDomains(hostnames, concurrency = 5) {
  const results = new Map();
  const queue = [...hostnames];

  async function worker() {
    while (queue.length > 0) {
      const host = queue.shift();
      if (!host) continue;
      const info = await getCertificateInfo(host);
      results.set(host, info);
    }
  }

  const workers = Array(Math.min(concurrency, hostnames.length))
    .fill(null)
    .map(() => worker());
  await Promise.all(workers);

  return results;
}

/**
 * Certificado con el que Plesk protege su propio panel (puerto 8443), con la forma de un dominio para
 * evaluateSsl(). No usa la API de Plesk: si está vencido, la API es justo lo que deja de funcionar.
 * @returns {Promise<{ name, label, sslStatus, sslExpiry, sslError? } | null>} null sin dirección de Plesk
 */
export async function getPanelCertificate(server, getInfo = getCertificateInfo) {
  const publicUrl = browserUrl(server);
  let u;
  try {
    u = new URL(publicUrl ?? server.url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const port = Number(u.port) || 443;
  const info = await getInfo(u.hostname.replace(/^\[|\]$/g, ''), port);
  // Autofirmado a propósito, o consultado como localhost: solo interesa cuándo vence
  const trustMatters = publicUrl !== null && !server.insecureTls;
  const status = info.status === 'untrusted' && !trustMatters ? 'valid' : info.status;
  const name = `${u.hostname}:${port}`;
  return { name, label: `panel de Plesk (${name})`, sslStatus: status, sslExpiry: info.expiry, ...(info.error ? { sslError: info.error } : {}) };
}
