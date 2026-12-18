import { Domain, ServerStats, MetricsHistory, MetricsRange, ServerActivity, LogSource, LogTail, LogLine } from '@/types/domain';

export const mockDomains: Domain[] = [
  {
    id: '1',
    name: 'empresa-ejemplo.es',
    ip: '192.168.1.100',
    status: 'active',
    sslStatus: 'valid',
    sslExpiry: '2025-08-15',
    domainExpiry: '2026-03-20',
    diskUsage: 2340,
    diskQuota: 10000,
    bandwidth: 45.2,
    createdAt: '2022-03-15',
    lastUpdated: '2025-01-28',
  },
  {
    id: '2',
    name: 'tienda-online.com',
    ip: '192.168.1.101',
    status: 'active',
    sslStatus: 'expiring',
    sslExpiry: '2025-02-10',
    domainExpiry: '2025-12-01',
    diskUsage: 8500,
    diskQuota: 15000,
    bandwidth: 120.8,
    createdAt: '2021-06-10',
    lastUpdated: '2025-01-27',
  },
  {
    id: '3',
    name: 'blog-personal.net',
    ip: '192.168.1.102',
    status: 'active',
    sslStatus: 'valid',
    sslExpiry: '2025-11-30',
    domainExpiry: '2026-01-15',
    diskUsage: 890,
    diskQuota: 5000,
    bandwidth: 12.4,
    createdAt: '2023-01-20',
    lastUpdated: '2025-01-26',
  },
  {
    id: '4',
    name: 'proyecto-antiguo.org',
    ip: '192.168.1.103',
    status: 'inactive',
    sslStatus: 'expired',
    sslExpiry: '2024-12-01',
    domainExpiry: '2025-02-28',
    diskUsage: 340,
    diskQuota: 2000,
    bandwidth: 0.5,
    createdAt: '2020-09-05',
    lastUpdated: '2024-11-15',
  },
  {
    id: '5',
    name: 'startup-tech.io',
    ip: '192.168.1.104',
    status: 'active',
    sslStatus: 'valid',
    sslExpiry: '2025-09-22',
    domainExpiry: '2027-04-10',
    diskUsage: 5600,
    diskQuota: 20000,
    bandwidth: 89.3,
    createdAt: '2024-04-10',
    lastUpdated: '2025-01-28',
  },
  {
    id: '6',
    name: 'web-corporativa.es',
    ip: '192.168.1.105',
    status: 'pending',
    sslStatus: 'valid',
    sslExpiry: '2025-07-15',
    domainExpiry: '2026-06-15',
    diskUsage: 120,
    diskQuota: 10000,
    bandwidth: 2.1,
    createdAt: '2025-01-20',
    lastUpdated: '2025-01-28',
  },
];

/**
 * Histórico de ejemplo (curvas suaves deterministas, no datos reales): el modo demo y el
 * respaldo sin API lo muestran rotulado como datos de ejemplo.
 */
export function mockMetricsHistory(range: MetricsRange, now: number = Date.now()): MetricsHistory {
  const step = range === '24h' ? 5 * 60 * 1000 : 30 * 60 * 1000;
  const count = range === '24h' ? 288 : 336;
  const round = (v: number) => Math.round(v * 10) / 10;
  const end = Math.floor(now / step) * step;
  const samples = Array.from({ length: count }, (_, i) => {
    const t = end - (count - 1 - i) * step;
    const hour = new Date(t).getHours() + new Date(t).getMinutes() / 60;
    const daily = Math.sin(((hour - 9) / 24) * 2 * Math.PI); // más carga de día
    const cpu = round(Math.max(2, 23 + 14 * daily + 5 * Math.sin(i * 0.23) * Math.cos(i * 0.051) + 1.5 * Math.sin(i * 1.3)));
    return {
      t,
      cpu,
      ...(range === '7d' ? { cpuMax: round(Math.min(100, cpu + 8 + 5 * Math.abs(Math.sin(i * 0.9)))) } : {}),
      ram: round(38 + 4 * daily + 1.5 * Math.sin(i * 0.53)),
      disk: round(35.6 + (i / count) * 0.4),
    };
  });
  return { range, intervalMs: 5 * 60 * 1000, sampling: true, samples };
}

export const mockServerStats: ServerStats = {
  cpuUsage: 23,
  ramUsage: 6.2,
  ramTotal: 16,
  diskUsage: 180,
  diskTotal: 500,
  uptime: '45 días, 12 horas',
  hostname: 'srv-plesk-01.ejemplo.es',
  os: 'Ubuntu 22.04 LTS',
  pleskVersion: 'Plesk Obsidian 18.0.60',
  services: [
    { id: 'web', title: 'Web Server (Apache)', state: 'running' },
    { id: 'nginx', title: 'Reverse Proxy Server (nginx)', state: 'running' },
    { id: 'smtp', title: 'SMTP Server (Postfix)', state: 'running' },
    { id: 'dns', title: 'DNS Server (BIND)', state: 'running' },
    { id: 'fail2ban', title: 'IP Address Banning (Fail2ban)', state: 'stopped', expectedStopped: true },
  ],
};

/** Registro de acciones de ejemplo (IP de documentación, no reales), la más reciente primero */
export function mockServerActivity(now: number = Date.now()): ServerActivity {
  const MIN = 60 * 1000;
  const entries: [number, string, string, string, string, string][] = [
    [12, 'updated', 'dns_zone', 'tienda-online.com', 'admin', '203.0.113.24'],
    [47, 'created', 'mailname', 'info@startup-tech.io', 'admin', '203.0.113.24'],
    [95, 'stopped', 'service', 'fail2ban', 'admin', '203.0.113.24'],
    [180, 'status_changed', 'domain_status', 'proyecto-antiguo.org', 'admin', '198.51.100.9'],
    [410, 'created', 'subdomain', 'blog.empresa-ejemplo.es', 'cliente-web', '192.0.2.77'],
    [720, 'updated', 'phosting', 'empresa-ejemplo.es', 'cliente-web', '192.0.2.77'],
    [1440, 'deleted', 'db', 'wp_pruebas', 'admin', '198.51.100.9'],
    [2900, 'created', 'domain', 'web-corporativa.es', 'admin', '198.51.100.9'],
  ];
  return {
    available: true,
    events: entries.map(([minutesAgo, type, cls, objectId, user, host], i) => ({
      id: 1000 - i,
      type,
      time: now - minutesAgo * MIN,
      class: cls,
      objectId,
      user,
      host,
    })),
  };
}

export const mockLogSources: LogSource[] = [
  { id: '1', name: 'nginx', path: '/var/log/nginx/error.log' },
  { id: '2', name: 'Plesk', path: '/var/log/plesk/panel.log' },
];

/** Líneas de log de ejemplo (formato nginx o Plesk), la más reciente primero */
export function mockLogTail(id: string, now: number = Date.now()): LogTail {
  const source = mockLogSources.find((s) => s.id === id) ?? mockLogSources[0];
  const stamp = (minutesAgo: number) => {
    const d = new Date(now - minutesAgo * 60 * 1000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const lines: LogLine[] =
    source.id === '2'
      ? [
          { text: `[${stamp(8)}] 2817:6763 ERR [panel] Unable to connect to the license server`, level: 'error' },
          { text: `[${stamp(64)}] 2817:6763 WARN [panel] Scheduled task took longer than expected`, level: 'warning' },
          { text: `[${stamp(180)}] 2817:6763 INFO [panel] Login of admin from 203.0.113.24`, level: 'info' },
        ]
      : [
          { text: `${stamp(3)} [error] 1204#0: *8812 open() "/var/www/vhosts/tienda-online.com/httpdocs/favicon.ico" failed (2: No such file or directory)`, level: 'error' },
          { text: `${stamp(26)} [warn] 1204#0: *8790 an upstream response is buffered to a temporary file`, level: 'warning' },
          { text: `${stamp(95)} [crit] 1204#0: *8701 SSL_do_handshake() failed (SSL: error:0A00006C:SSL routines::bad key share)`, level: 'error' },
          { text: `${stamp(240)} [notice] 1200#0: signal process started`, level: 'info' },
        ];
  return { ...source, available: true, size: 48213, modifiedAt: now - 3 * 60 * 1000, truncated: true, lines };
}
