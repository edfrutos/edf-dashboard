import { Router } from 'express';
import { getDomains, getDomainById, getServerIps } from '../services/plesk.js';
import { getCertificatesForDomains, getCertificateInfo } from '../services/sslCertificate.js';
import { getWebspaceStatsBatch } from '../services/pleskXml.js';
import { primaryServer } from '../services/servers.js';

export const domainsRouter = Router();

function ipToString(ip) {
  if (typeof ip === 'string') return ip;
  if (ip && typeof ip === 'object') {
    return ip.ipv4 ?? ip.ipv6 ?? ip.ip_address ?? ip.address ?? ip.ip ?? null;
  }
  return null;
}

function extractIp(details) {
  if (!details) return null;
  let ips = details.ip_addresses ?? details.ip ?? details.addresses;
  if (Array.isArray(ips) && ips.length > 0) ips = ips[0];
  const str = ipToString(ips);
  if (str) return str;
  return null;
}

function extractSsl(details) {
  if (!details) return { status: 'none', expiry: '' };
  // Plesk puede devolver el certificado en distintas rutas
  const cert =
    details.certificate ??
    details.ssl ??
    details.hosting_certificate ??
    details.hosting?.certificate ??
    details.hosting?.ssl ??
    (Array.isArray(details.certificates) && details.certificates[0]) ??
    details._embedded?.certificate ??
    details._embedded?.certificates?.[0];
  if (!cert) return { status: 'none', expiry: '' };
  const expiry =
    cert.valid_to ??
    cert.expiry ??
    cert.not_after ??
    cert.validTo ??
    cert.expiration_date ??
    (typeof cert === 'string' ? cert : '');
  const hasCert = !!expiry;
  let status = 'none';
  if (hasCert) {
    const expDate = expiry ? new Date(expiry) : null;
    if (expDate && !isNaN(expDate.getTime())) {
      const daysLeft = (expDate - new Date()) / (1000 * 60 * 60 * 24);
      status = daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring' : 'valid';
    } else {
      status = 'valid';
    }
  }
  const expiryStr = typeof expiry === 'string' ? expiry.split('T')[0] : '';
  return { status, expiry: expiryStr || '' };
}

function mapStatus(pleskStatus) {
  if (!pleskStatus) return 'active';
  const s = String(pleskStatus).toLowerCase();
  if (s === '0' || s === 'active' || s === 'enabled') return 'active';
  if (s === '16' || s === 'suspended' || s === 'disabled') return 'inactive';
  if (s === 'expired') return 'expired';
  return 'active';
}

/**
 * Dominios inactivos a propósito (expectedInactive del servidor):
 * no generan aviso en la campana. Un nombre cubre también sus subdominios, porque al suspender
 * una suscripción quedan inactivos con ella.
 */
const normalizeExpected = (names) =>
  names.map((name) => name.toLowerCase().replace(/^\*?\./, '').replace(/\.$/, '')).filter(Boolean);

function isExpectedInactive(name, expected) {
  const n = String(name || '').toLowerCase();
  return n !== '' && expected.some((e) => n === e || n.endsWith(`.${e}`));
}

function extractDomainExpiry(details) {
  if (!details) return '';
  return (
    details.domain_expiry ??
    details.domainExpiry ??
    details.expiration_date ??
    details.gen_info?.domain_expiry ??
    details.gen_info?.expiration_date ??
    ''
  );
}

function extractDiskAndBandwidth(details) {
  if (!details) return { diskUsage: 0, diskQuota: 1, bandwidth: 0 };
  const diskUsage =
    details.disk_usage ??
    details.diskUsage ??
    details.stat?.disk_space ??
    details.resource_usage?.disk_space ??
    0;
  const diskQuota =
    details.disk_quota ??
    details.diskQuota ??
    details.limits?.disk_space ??
    details.hosting?.disk_space ??
    1;
  const trafficBytes =
    details.bandwidth ??
    details.traffic ??
    details.stat?.traffic ??
    details.resource_usage?.traffic ??
    0;
  // Plesk informa el tráfico en bytes (igual que stat.traffic en la XML API).
  // Convertir siempre: el umbral anterior (> 1e9) dejaba valores pequeños en bytes etiquetados como GB.
  // Sin redondear: el redondeo por fila hacía que el tráfico pequeño sumara 0 en el total.
  // La UI redondea al mostrar.
  const raw = parseInt(trafficBytes, 10) || 0;
  const bandwidthGb = raw / (1024 * 1024 * 1024);
  return { diskUsage, diskQuota, bandwidth: bandwidthGb };
}

function mapPleskDomainToDashboard(server, pleskDomain, details = null, sslOverride = null, webspaceOverride = null) {
  const isSubdomain = (pleskDomain.base_domain_id ?? 0) > 0;
  // Suscripción (webspace) cuyas métricas de disco/tráfico se muestran en esta fila.
  // Los subdominios comparten las de su suscripción padre: no deben sumarse dos veces.
  const subscriptionId = String(isSubdomain ? pleskDomain.base_domain_id : pleskDomain.id);
  const ip = extractIp(details) ?? extractIp(pleskDomain) ?? '-';
  const ssl =
    sslOverride ?? extractSsl(details) ?? extractSsl(pleskDomain) ?? { status: 'none', expiry: '' };

  const rest = extractDiskAndBandwidth(details);
  const diskUsage = webspaceOverride?.diskUsage ?? rest.diskUsage;
  const diskQuota = webspaceOverride?.diskQuota ?? rest.diskQuota;
  const bandwidth = webspaceOverride?.bandwidth ?? rest.bandwidth;
  const domainExpiry =
    webspaceOverride?.domainExpiry ||
    extractDomainExpiry(details) ||
    extractDomainExpiry(pleskDomain);

  // type=domain para subdominios; type=site para dominios principales (incluidos multisitio)
  const pleskOverviewType = isSubdomain ? 'domain' : 'site';
  const name = pleskDomain.name || pleskDomain.ascii_name;
  const status = mapStatus(details?.status ?? pleskDomain.status);

  return {
    id: String(pleskDomain.id),
    name,
    ip,
    status,
    expectedInactive: status === 'inactive' && isExpectedInactive(name, normalizeExpected(server.expectedInactive)),
    sslStatus: ssl.status,
    sslExpiry: ssl.expiry,
    ...(ssl.error ? { sslError: ssl.error } : {}),
    domainExpiry,
    diskUsage,
    diskQuota: diskQuota > 0 ? diskQuota : 1,
    bandwidth,
    createdAt: pleskDomain.created || '',
    lastUpdated: pleskDomain.created || '',
    baseDomainId: pleskDomain.base_domain_id,
    isSubdomain,
    subscriptionId,
    sharedStats: isSubdomain && !!webspaceOverride,
    wwwRoot: pleskDomain.www_root,
    pleskOverviewType,
  };
}

/**
 * Todos los dominios con su SSL real (conexión TLS a cada uno), disco y tráfico.
 * La usan /api/domains y la comprobación periódica de certificados de los avisos.
 */
export async function fetchDashboardDomains(server = primaryServer()) {
  const [pleskDomains, serverIps] = await Promise.all([
    getDomains(server),
    getServerIps(server),
  ]);
  const domainList = Array.isArray(pleskDomains) ? pleskDomains : [];
  const defaultIp = serverIps[0] ?? '-';

  // La API Plesk no devuelve info de certificados; obtenemos SSL real conectando por HTTPS
  const hostnames = domainList.map((d) => d.name || d.ascii_name).filter(Boolean);
  const [certsMap, webspaceStatsMap] = await Promise.all([
    getCertificatesForDomains(hostnames, 6),
    getWebspaceStatsBatch(domainList, server),
  ]);

  const detailsResults = await Promise.allSettled(
    domainList.map((d) => getDomainById(d.id, server))
  );

  return domainList.map((d, i) => {
    const result = detailsResults[i];
    const details = result?.status === 'fulfilled' ? result.value : null;
    const detailObj = Array.isArray(details) ? details[0] : details;
    const hostname = d.name || d.ascii_name;
    const sslOverride = hostname ? certsMap.get(hostname) : null;
    const webspaceOverride = webspaceStatsMap.get(String(d.id)) ?? null;
    const mapped = mapPleskDomainToDashboard(server, d, detailObj, sslOverride, webspaceOverride);
    if (mapped.ip === '-' && defaultIp !== '-') mapped.ip = defaultIp;
    return mapped;
  });
}

domainsRouter.get('/', async (req, res) => {
  try {
    res.json(await fetchDashboardDomains(req.plesk));
  } catch (error) {
    console.error('[domains] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch domains',
      message: error.message,
    });
  }
});

domainsRouter.get('/:id', async (req, res) => {
  // Los ids de Plesk son numéricos; evita reenviar rutas arbitrarias a la API
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid domain id', message: 'El id de dominio debe ser numérico' });
  }
  try {
    const details = await getDomainById(req.params.id, req.plesk);
    const domain = Array.isArray(details) ? details[0] : details;
    if (!domain) return res.status(404).json({ error: 'Domain not found' });
    const hostname = domain.name || domain.ascii_name;
    const [sslOverride, webspaceStatsMap] = await Promise.all([
      hostname ? getCertificateInfo(hostname) : null,
      getWebspaceStatsBatch([domain], req.plesk),
    ]);
    const webspaceOverride = webspaceStatsMap.get(String(domain.id)) ?? null;
    res.json(mapPleskDomainToDashboard(req.plesk, domain, domain, sslOverride, webspaceOverride));
  } catch (error) {
    if (error.status === 404) {
      return res.status(404).json({ error: 'Domain not found', message: error.message });
    }
    console.error('[domains/:id] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch domain',
      message: error.message,
    });
  }
});
