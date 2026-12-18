/**
 * Plesk XML API client para estadísticas no expuestas en REST API v2:
 * - Servidor: CPU, RAM, disco, uptime (server.get_stat)
 * - Dominios: disco, ancho de banda (webspace.get con disk_usage/stat)
 *
 * Requiere PLESK_USER y PLESK_PASSWORD en .env (usuario admin/root).
 * Si no están configurados, las funciones devuelven null y se usan valores por defecto.
 */
import https from 'https';
import axios from 'axios';
import { XMLParser } from 'fast-xml-parser';

const PLESK_BASE = (process.env.PLESK_URL || '').replace(/\/api\/v2.*$/, '').replace(/\/$/, '') || '';
const PLESK_USER = process.env.PLESK_USER || '';
const PLESK_PASSWORD = process.env.PLESK_PASSWORD || '';
const PLESK_INSECURE = process.env.PLESK_INSECURE_SKIP_TLS === '1' || process.env.PLESK_INSECURE_SKIP_TLS === 'true';

const httpsAgent = new https.Agent({
  rejectUnauthorized: !PLESK_INSECURE,
});

const parser = new XMLParser({ ignoreAttributes: false });

function isConfigured() {
  return !!(PLESK_BASE && PLESK_USER && PLESK_PASSWORD);
}

async function pleskXmlRequest(packet) {
  if (!isConfigured()) return null;
  const url = `${PLESK_BASE}/enterprise/control/agent.php`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><packet>${packet}</packet>`;
  try {
    const response = await axios({
      method: 'POST',
      url,
      data: xml,
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'HTTP_AUTH_LOGIN': PLESK_USER,
        'HTTP_AUTH_PASSWD': PLESK_PASSWORD,
      },
      httpsAgent,
      timeout: 15000,
    });
    const data = parser.parse(response.data);
    return data?.packet ?? null;
  } catch (err) {
    console.error('[pleskXml] Error:', err.message);
    return null;
  }
}

/** Avisar una sola vez si load_avg no encaja con el formato porcentual. */
let warnedCpuFormat = false;

/**
 * Servicios que se espera que estén detenidos (PLESK_SERVICES_EXPECTED_STOPPED, ids separados
 * por comas). P. ej. fail2ban cuando la protección la hace Imunify360.
 */
function getExpectedStopped() {
  return new Set(
    (process.env.PLESK_SERVICES_EXPECTED_STOPPED || '')
      .split(',')
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Estado de los servicios de Plesk (<services_state>). Omite los no instalados (state 'none').
 * Marca expectedStopped en los detenidos que figuran en PLESK_SERVICES_EXPECTED_STOPPED.
 * @returns {Array<{id: string, title: string, state: string, expectedStopped: boolean}>|null} null si Plesk no lo devuelve
 */
function parseServicesState(servicesState) {
  if (!servicesState) return null;
  const expectedStopped = getExpectedStopped();
  const srv = servicesState.srv;
  const list = Array.isArray(srv) ? srv : srv ? [srv] : [];
  return list
    .map((s) => {
      const id = String(s.id ?? '');
      const state = String(s.state ?? 'unknown');
      return {
        id,
        title: String(s.title ?? s.id ?? ''),
        state,
        expectedStopped: state !== 'running' && expectedStopped.has(id.toLowerCase()),
      };
    })
    .filter((s) => s.id && s.state !== 'none');
}

/**
 * Obtiene estadísticas del servidor (CPU, RAM, disco, uptime) y el estado de sus servicios
 * en una sola petición XML, para no multiplicar las llamadas a Plesk.
 * @returns {Promise<{cpuUsage: number, ramUsage: number, ramTotal: number, diskUsage: number, diskTotal: number, uptime: string, services: Array|null}|null>}
 */
export async function getServerStatistics() {
  const packet = '<server><get><stat/><services_state/></get></server>';
  const result = await pleskXmlRequest(packet);
  if (!result?.server?.get?.result?.stat) return null;
  const services = parseServicesState(result.server.get.result.services_state);

  const stat = result.server.get.result.stat;
  const other = stat.other ?? {};
  const mem = stat.mem ?? {};
  const load = stat.load_avg ?? {};
  const diskspace = stat.diskspace ?? {};

  // uptime en segundos
  const uptimeSec = parseInt(other.uptime, 10) || 0;
  const uptimeStr = uptimeSec > 0 ? formatUptime(uptimeSec) : '';

  // RAM: total y used en bytes
  const ramTotal = parseInt(mem.total, 10) || 0;
  const ramUsed = parseInt(mem.used, 10) || 0;

  // Disco: sumar todos los devices
  let diskTotal = 0;
  let diskUsed = 0;
  const devices = Array.isArray(diskspace.device) ? diskspace.device : (diskspace.device ? [diskspace.device] : []);
  for (const d of devices) {
    diskTotal += parseInt(d.total, 10) || 0;
    diskUsed += parseInt(d.used, 10) || 0;
  }

  // CPU: según la documentación de la XML API, load_avg.l1 es el uso medio de CPU en %
  // del último minuto (<l1>10</l1> = 10 %). Es el formato por defecto.
  // Si una instalación devuelve en realidad load average × 100, se puede indicar con
  // PLESK_CPU_FORMAT=load: entonces uso ≈ (l1 / 100) / PLESK_CPU_CORES × 100, que es
  // una estimación de carga normalizada, no utilización exacta de CPU.
  const rawL1 = load.l1;
  const load1 =
    typeof rawL1 === 'number' ? rawL1 : parseFloat(rawL1?.['#text'] ?? rawL1 ?? '0') || 0;

  const cpuFormat = (process.env.PLESK_CPU_FORMAT || 'percent').trim().toLowerCase();
  let cpuUsage;
  /** 'exact' = % que informa Plesk; 'estimated' = derivado de la carga media */
  let cpuUsageNote;
  let numCores = null;
  if (cpuFormat === 'load') {
    numCores = parseInt(process.env.PLESK_CPU_CORES, 10) || 4;
    cpuUsage = Math.round((load1 / 100 / numCores) * 100);
    cpuUsageNote = 'estimated';
  } else {
    cpuUsage = Math.round(load1);
    cpuUsageNote = 'exact';
    // Un porcentaje no puede pasar de 100: si ocurre, el servidor probablemente envía carga × 100
    const values = [load.l1, load.l5, load.l15].map((v) => parseFloat(v?.['#text'] ?? v)).filter(Number.isFinite);
    if (values.some((v) => v > 100) && !warnedCpuFormat) {
      warnedCpuFormat = true;
      console.warn(`[pleskXml] load_avg con valores > 100 (${values.join(', ')}): no parecen porcentajes. Prueba PLESK_CPU_FORMAT=load y PLESK_CPU_CORES.`);
    }
  }
  cpuUsage = Math.min(100, Math.max(0, cpuUsage));

  if (process.env.DEBUG_PLESK_CPU === '1') {
    console.log('[pleskXml] CPU raw:', { load_avg: load, load1, cpuFormat, numCores, cpuUsage, cpuUsageNote });
  }

  return {
    cpuUsage,
    cpuUsageNote,
    ramUsage: Math.round(ramUsed / (1024 * 1024 * 1024) * 100) / 100,
    ramTotal: Math.round(ramTotal / (1024 * 1024 * 1024) * 100) / 100,
    diskUsage: Math.round(diskUsed / (1024 * 1024 * 1024) * 100) / 100,
    diskTotal: Math.round(diskTotal / (1024 * 1024 * 1024) * 100) / 100,
    uptime: uptimeStr,
    services,
  };
}

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || parts.length === 0) parts.push(`${m}m`);
  return parts.join(' ');
}

/**
 * Obtiene disco, tráfico y fecha de expiración para una suscripción (webspace) por id.
 * @param {number|string} webspaceId - ID de la suscripción (domain id en REST)
 * @returns {Promise<{diskUsage: number, diskQuota: number, bandwidth: number, domainExpiry: string}|null>}
 */
export async function getWebspaceStats(webspaceId) {
  const id = String(webspaceId);
  const packet = `<webspace><get><filter><id>${id}</id></filter><dataset><disk_usage/><stat/><limits/><gen_info/></dataset></get></webspace>`;
  const result = await pleskXmlRequest(packet);
  if (!result?.webspace?.get?.result) return null;

  const results = Array.isArray(result.webspace.get.result) ? result.webspace.get.result : [result.webspace.get.result];
  const r = results.find((res) => String(res['filter-id'] || res.id) === id) ?? results[0];
  if (r?.status !== 'ok' || !r.data) return null;

  const data = r.data;
  const diskUsageBytes = sumDiskUsage(data.disk_usage);
  const trafficBytes = parseInt(data.stat?.traffic, 10) || 0;
  // Sin redondear (la UI redondea al mostrar) para no perder tráfico pequeño en las sumas
  const bandwidthGb = trafficBytes / (1024 * 1024 * 1024);

  // disk_quota puede estar en limits (bytes)
  let diskQuotaBytes = 0;
  const limits = data.limits;
  if (limits) {
    const overuse = limits.overuse;
    if (overuse) {
      const disk = overuse.disk;
      if (disk) diskQuotaBytes = parseInt(disk.limit, 10) || parseInt(disk, 10) || 0;
    }
  }
  if (diskQuotaBytes === 0) diskQuotaBytes = Math.max(diskUsageBytes * 2, 1024 * 1024 * 1024);

  const diskUsageMb = Math.round(diskUsageBytes / (1024 * 1024));
  const diskQuotaMb = Math.round(diskQuotaBytes / (1024 * 1024)) || 1024;

  const genInfo = data.gen_info ?? {};
  const domainExpiry =
    genInfo.domain_expiry ??
    genInfo.expiration_date ??
    genInfo.exp_date ??
    genInfo.expiry ??
    '';

  return {
    diskUsage: diskUsageMb,
    diskQuota: diskQuotaMb,
    bandwidth: bandwidthGb,
    domainExpiry: typeof domainExpiry === 'string' ? domainExpiry : '',
  };
}

function sumDiskUsage(diskUsage) {
  if (!diskUsage) return 0;
  const fields = ['httpdocs', 'httpsdocs', 'subdomains', 'web_users', 'anonftp', 'logs', 'dbases', 'mysql_dbases', 'mssql_dbases', 'mailboxes', 'webapps', 'maillists', 'domaindumps', 'configs', 'chroot'];
  let sum = 0;
  for (const f of fields) {
    const val = diskUsage[f];
    if (val != null) sum += parseInt(val, 10) || 0;
  }
  return sum;
}

/**
 * Obtiene disco y tráfico para múltiples webspaces.
 * Para subdominios usa base_domain_id (la suscripción padre).
 * @param {Array<{id: string, base_domain_id?: number}>} domains - Lista de dominios
 * @returns {Promise<Map<string, {diskUsage: number, diskQuota: number, bandwidth: number}>>}
 */
export async function getWebspaceStatsBatch(domains) {
  const map = new Map();
  if (!isConfigured()) return map;

  const ids = new Set();
  const idToDomainIds = new Map(); // webspaceId -> [domain ids que lo usan]
  for (const d of domains) {
    const bid = d.base_domain_id ?? 0;
    const wid = bid > 0 ? String(bid) : String(d.id);
    ids.add(wid);
    if (!idToDomainIds.has(wid)) idToDomainIds.set(wid, []);
    idToDomainIds.get(wid).push(String(d.id));
  }

  await Promise.all(
    [...ids].map(async (id) => {
      const stats = await getWebspaceStats(id);
      if (stats) {
        for (const did of idToDomainIds.get(id) ?? []) {
          map.set(did, stats);
        }
      }
    })
  );

  return map;
}

/** Una entrada del Registro de acciones sin id numérico no se puede ordenar ni deduplicar */
function parseActionEvent(e) {
  const id = parseInt(e?.id, 10);
  const time = parseInt(e?.time, 10);
  if (!Number.isFinite(id)) return null;
  const text = (v) => (v == null ? '' : String(v?.['#text'] ?? v).trim());
  return {
    id,
    type: text(e.type),
    // Plesk da segundos Unix; la UI trabaja en ms
    time: Number.isFinite(time) ? time * 1000 : null,
    class: text(e.class),
    objectId: text(e.obj_id),
    user: text(e.user),
    host: text(e.host),
  };
}

/** Resultado de event_log: Plesk lo envuelve en el nodo de la operación, salvo get-last-id en algunas versiones */
function eventLogResult(packet, operation) {
  const log = packet?.event_log;
  const result = log?.[operation]?.result ?? log?.result;
  return result?.status === 'ok' ? result : null;
}

/**
 * Últimas entradas del Registro de acciones de Plesk (operador event_log, solo administrador):
 * quién creó, cambió o borró qué objeto, cuándo y desde qué IP.
 * Pide primero el id de la última acción y después solo las `limit` últimas, para no
 * descargar el registro entero. Nunca usa event_log/get: con flush_selected_range borraría el registro.
 * @returns {Promise<Array<{id: number, type: string, time: number|null, class: string, objectId: string, user: string, host: string}>|null>}
 *   la más reciente primero; null si la XML API no está configurada o Plesk no responde
 */
export async function getActionLog(limit = 50) {
  const last = eventLogResult(await pleskXmlRequest('<event_log><get-last-id/></event_log>'), 'get-last-id');
  if (!last) return null;
  const lastId = parseInt(last.id, 10);
  // Registro vacío: Plesk no devuelve id
  if (!Number.isFinite(lastId)) return [];

  const fromId = Math.max(1, lastId - limit + 1);
  const result = eventLogResult(
    await pleskXmlRequest(`<event_log><get_events><lastId>${fromId}</lastId></get_events></event_log>`),
    'get_events',
  );
  if (!result) return null;
  const raw = Array.isArray(result.event) ? result.event : result.event ? [result.event] : [];
  return raw
    .map(parseActionEvent)
    .filter(Boolean)
    .sort((a, b) => b.id - a.id)
    .slice(0, limit);
}
