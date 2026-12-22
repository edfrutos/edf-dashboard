import https from 'https';
import axios from 'axios';
import { primaryServer } from './servers.js';

/*
 * Cada función recibe al final el servidor al que preguntar (services/servers.js); sin él, el del .env.
 */

const strictAgent = new https.Agent({ rejectUnauthorized: true });
const insecureAgent = new https.Agent({ rejectUnauthorized: false });

/** Opciones de conexión comunes a la REST y la XML API */
export const connectionOptions = (server) => ({
  httpsAgent: server.insecureTls ? insecureAgent : strictAgent,
  timeout: 15000,
  // Una redirección reenviaría las credenciales a otro sitio
  ...(server.primary ? {} : { maxRedirects: 0 }),
});

/** Error de la API de Plesk que conserva el código HTTP de la respuesta (err.status). */
export class PleskApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'PleskApiError';
    this.status = status;
  }
}

async function pleskFetch(path, server, { method = 'GET', data, timeout } = {}) {
  if (!server.url || !server.apiKey) {
    throw new Error('PLESK_URL and PLESK_API_KEY must be set in environment');
  }

  const url = `${server.url}${path}`;
  try {
    const response = await axios({
      ...connectionOptions(server),
      ...(timeout && { timeout }),
      url,
      method,
      ...(data !== undefined && { data }),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-API-Key': server.apiKey,
      },
    });
    return response.data;
  } catch (err) {
    if (err.response) {
      const text = typeof err.response.data === 'string' ? err.response.data : JSON.stringify(err.response.data);
      throw new PleskApiError(`Plesk API error ${err.response.status}: ${text}`, err.response.status);
    }
    if (err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || err.message?.includes('self-signed')) {
      throw new Error(
        `Plesk usa certificado autofirmado. ${server.primary ? 'Añade PLESK_INSECURE_SKIP_TLS=1 en .env' : 'Marca «Aceptar certificado autofirmado»'}`,
      );
    }
    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
      throw new Error(`No se puede conectar a Plesk (${err.code}). Revisa ${server.primary ? 'PLESK_URL' : 'la dirección'} y que el servidor esté accesible.`);
    }
    throw new Error(err.message || 'fetch failed');
  }
}

function toArray(data) {
  if (Array.isArray(data)) return data;
  if (data?._embedded?.items) return data._embedded.items;
  if (data?.objects) return data.objects;
  if (data?.domains) return data.domains;
  if (data?.clients) return data.clients;
  return [];
}

/**
 * Ejecuta una utilidad de línea de comandos de Plesk por la API REST (POST /api/v2/cli/<comando>/call).
 * Los parámetros van siempre fijados por el backend: nunca llegan del navegador.
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export async function runPleskCli(server, command, params, { timeout } = {}) {
  const data = await pleskFetch(`/api/v2/cli/${encodeURIComponent(command)}/call`, server, { method: 'POST', data: { params }, timeout });
  return { code: Number(data?.code ?? -1), stdout: String(data?.stdout ?? ''), stderr: String(data?.stderr ?? '') };
}

export async function getDomains(server = primaryServer()) {
  const data = await pleskFetch('/api/v2/domains', server);
  return toArray(data);
}

export async function getDomainById(id, server = primaryServer()) {
  const data = await pleskFetch(`/api/v2/domains/${id}`, server);
  return Array.isArray(data) ? data : (data?._embedded?.items ?? [data].filter(Boolean));
}

export async function getServerInfo(server = primaryServer()) {
  const data = await pleskFetch('/api/v2/server', server);
  return Array.isArray(data) ? data[0] : (data?.objects?.[0] ?? data?._embedded?.items?.[0] ?? data);
}

function ipToString(ip) {
  if (typeof ip === 'string') return ip;
  if (ip && typeof ip === 'object') {
    return ip.ipv4 ?? ip.ipv6 ?? ip.ip_address ?? ip.address ?? ip.ip ?? null;
  }
  return null;
}

export async function getServerIps(server = primaryServer()) {
  try {
    const data = await pleskFetch('/api/v2/server/ips', server);
    const ips = data?.objects ?? (Array.isArray(data) ? data : []);
    return ips.map((i) => ipToString(i)).filter(Boolean);
  } catch {
    return [];
  }
}

/** Lista clientes/usuarios de Plesk (admins, resellers, customers). Lanza si Plesk falla. */
export async function getClients(server = primaryServer()) {
  const data = await pleskFetch('/api/v2/clients', server);
  return toArray(data);
}

/** Obtiene el usuario administrador actual (desde Plesk, o si falla el usuario configurado) */
export async function getAdminUser(server = primaryServer()) {
  const pleskUser = server.user;
  const fallback = {
    login: pleskUser || 'admin',
    name: pleskUser || 'Administrador',
    email: null,
    type: 'admin',
    company: null,
  };

  try {
    const clients = await getClients(server);
    if (!Array.isArray(clients) || clients.length === 0) return fallback;

    const admin = clients.find(
      (c) =>
        (c.type === 'admin' || c.type === 'administrator' || c.role === 'admin') ||
        (c.login && pleskUser && String(c.login).toLowerCase() === String(pleskUser).toLowerCase())
    );
    if (admin) {
      return {
        id: admin.id,
        login: admin.login || admin.name || pleskUser,
        name: admin.name || admin.login || pleskUser,
        email: admin.email || null,
        type: admin.type || admin.role || 'admin',
        company: admin.company || null,
      };
    }
  } catch {
    /* fallback */
  }
  return fallback;
}
