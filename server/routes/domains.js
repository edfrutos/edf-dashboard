import { Router } from 'express';
import { getDomains, getDomainById, getServerIps } from '../services/plesk.js';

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
  const cert = details.certificate ?? details.ssl ?? details.hosting_certificate;
  if (!cert) return { status: 'none', expiry: '' };
  const expiry = cert.valid_to ?? cert.expiry ?? cert.not_after ?? '';
  const hasCert = !!expiry;
  let status = 'none';
  if (hasCert) {
    const expDate = expiry ? new Date(expiry) : null;
    if (expDate) {
      const daysLeft = (expDate - new Date()) / (1000 * 60 * 60 * 24);
      status = daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring' : 'valid';
    } else status = 'valid';
  }
  return { status, expiry: expiry?.split('T')[0] ?? '' };
}

function mapStatus(pleskStatus) {
  if (!pleskStatus) return 'active';
  const s = String(pleskStatus).toLowerCase();
  if (s === '0' || s === 'active' || s === 'enabled') return 'active';
  if (s === '16' || s === 'suspended' || s === 'disabled') return 'inactive';
  if (s === 'expired') return 'expired';
  return 'active';
}

function mapPleskDomainToDashboard(pleskDomain, details = null) {
  const isSubdomain = (pleskDomain.base_domain_id ?? 0) > 0;
  const ip = extractIp(details) ?? extractIp(pleskDomain) ?? '-';
  const ssl = extractSsl(details) ?? extractSsl(pleskDomain) ?? { status: 'none', expiry: '' };

  return {
    id: String(pleskDomain.id),
    name: pleskDomain.name || pleskDomain.ascii_name,
    ip,
    status: mapStatus(details?.status ?? pleskDomain.status),
    sslStatus: ssl.status,
    sslExpiry: ssl.expiry,
    domainExpiry: details?.domain_expiry ?? '',
    diskUsage: details?.disk_usage ?? 0,
    diskQuota: details?.disk_quota ?? 1,
    bandwidth: details?.bandwidth ?? 0,
    createdAt: pleskDomain.created || '',
    lastUpdated: pleskDomain.created || '',
    baseDomainId: pleskDomain.base_domain_id,
    isSubdomain,
    wwwRoot: pleskDomain.www_root,
  };
}

domainsRouter.get('/', async (req, res) => {
  try {
    const [pleskDomains, serverIps] = await Promise.all([
      getDomains(),
      getServerIps(),
    ]);
    const domainList = Array.isArray(pleskDomains) ? pleskDomains : [];
    const defaultIp = serverIps[0] ?? '-';

    const detailsResults = await Promise.allSettled(
      domainList.map((d) => getDomainById(d.id))
    );

    const domains = domainList.map((d, i) => {
      const result = detailsResults[i];
      const details = result?.status === 'fulfilled' ? result.value : null;
      const detailObj = Array.isArray(details) ? details[0] : details;
      const mapped = mapPleskDomainToDashboard(d, detailObj);
      if (mapped.ip === '-' && defaultIp !== '-') mapped.ip = defaultIp;
      return mapped;
    });

    res.json(domains);
  } catch (error) {
    console.error('[domains] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch domains',
      message: error.message,
    });
  }
});

domainsRouter.get('/:id', async (req, res) => {
  try {
    const details = await getDomainById(req.params.id);
    const domain = Array.isArray(details) ? details[0] : details;
    if (!domain) return res.status(404).json({ error: 'Domain not found' });
    res.json(mapPleskDomainToDashboard(domain, domain));
  } catch (error) {
    console.error('[domains/:id] Error:', error.message);
    res.status(500).json({
      error: 'Failed to fetch domain',
      message: error.message,
    });
  }
});
