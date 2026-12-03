import https from 'https';
import axios from 'axios';

const PLESK_URL = process.env.PLESK_URL?.replace(/\/$/, '') || '';
const PLESK_API_KEY = process.env.PLESK_API_KEY || '';
const PLESK_INSECURE = process.env.PLESK_INSECURE_SKIP_TLS === '1' || process.env.PLESK_INSECURE_SKIP_TLS === 'true';

const httpsAgent = new https.Agent({
  rejectUnauthorized: !PLESK_INSECURE,
});

/** Error de la API de Plesk que conserva el código HTTP de la respuesta (err.status). */
export class PleskApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'PleskApiError';
    this.status = status;
  }
}

async function pleskFetch(path, options = {}) {
  if (!PLESK_URL || !PLESK_API_KEY) {
    throw new Error('PLESK_URL and PLESK_API_KEY must be set in environment');
  }

  const url = `${PLESK_URL}${path.startsWith('/') ? path : `/${path}`}`;
  try {
    const response = await axios({
      ...options,
      url,
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-API-Key': PLESK_API_KEY,
        ...options.headers,
      },
      httpsAgent,
      timeout: 15000,
    });
    return response.data;
  } catch (err) {
    if (err.response) {
      const text = typeof err.response.data === 'string' ? err.response.data : JSON.stringify(err.response.data);
      throw new PleskApiError(`Plesk API error ${err.response.status}: ${text}`, err.response.status);
    }
    if (err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || err.message?.includes('self-signed')) {
      throw new Error('Plesk usa certificado autofirmado. Añade PLESK_INSECURE_SKIP_TLS=1 en .env');
    }
    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
      throw new Error(`No se puede conectar a Plesk (${err.code}). Revisa PLESK_URL y que el servidor esté accesible.`);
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

export async function getDomains() {
  const data = await pleskFetch('/api/v2/domains');
  return toArray(data);
}

export async function getDomainById(id) {
  const data = await pleskFetch(`/api/v2/domains/${id}`);
  return Array.isArray(data) ? data : (data?._embedded?.items ?? [data].filter(Boolean));
}

export async function getServerInfo() {
  const data = await pleskFetch('/api/v2/server');
  return Array.isArray(data) ? data[0] : (data?.objects?.[0] ?? data?._embedded?.items?.[0] ?? data);
}

function ipToString(ip) {
  if (typeof ip === 'string') return ip;
  if (ip && typeof ip === 'object') {
    return ip.ipv4 ?? ip.ipv6 ?? ip.ip_address ?? ip.address ?? ip.ip ?? null;
  }
  return null;
}

export async function getServerIps() {
  try {
    const data = await pleskFetch('/api/v2/server/ips');
    const ips = data?.objects ?? (Array.isArray(data) ? data : []);
    return ips.map((i) => ipToString(i)).filter(Boolean);
  } catch {
    return [];
  }
}

/** Lista clientes/usuarios de Plesk (admins, resellers, customers). Lanza si Plesk falla. */
export async function getClients() {
  const data = await pleskFetch('/api/v2/clients');
  return toArray(data);
}

/** Obtiene el usuario administrador actual (desde Plesk o fallback a PLESK_USER) */
export async function getAdminUser() {
  const pleskUser = process.env.PLESK_USER || '';
  const fallback = {
    login: pleskUser || 'admin',
    name: pleskUser || 'Administrador',
    email: null,
    type: 'admin',
    company: null,
  };

  try {
    const clients = await getClients();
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
