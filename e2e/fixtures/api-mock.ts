/**
 * Respuestas mock para interceptar /api/* en tests E2E.
 * Coincide con el formato de src/data/mockData.ts
 */

import type { Page } from '@playwright/test';

export const mockDomains = [
  { id: '1', name: 'empresa-ejemplo.es', ip: '192.168.1.100', status: 'active', sslStatus: 'valid', sslExpiry: '2025-08-15', domainExpiry: '2026-03-20', diskUsage: 2340, diskQuota: 10000, bandwidth: 45.2, createdAt: '2022-03-15', lastUpdated: '2025-01-28' },
  { id: '2', name: 'tienda-online.com', ip: '192.168.1.101', status: 'active', sslStatus: 'expiring', sslExpiry: '2025-02-10', domainExpiry: '2025-12-01', diskUsage: 8500, diskQuota: 15000, bandwidth: 120.8, createdAt: '2021-06-10', lastUpdated: '2025-01-27' },
  { id: '3', name: 'blog-personal.net', ip: '192.168.1.102', status: 'active', sslStatus: 'valid', sslExpiry: '2025-11-30', domainExpiry: '2026-01-15', diskUsage: 890, diskQuota: 5000, bandwidth: 12.4, createdAt: '2023-01-20', lastUpdated: '2025-01-26' },
  { id: '4', name: 'proyecto-antiguo.org', ip: '192.168.1.103', status: 'inactive', sslStatus: 'expired', sslExpiry: '2024-12-01', domainExpiry: '2025-02-28', diskUsage: 340, diskQuota: 2000, bandwidth: 0.5, createdAt: '2020-09-05', lastUpdated: '2024-11-15' },
  { id: '5', name: 'startup-tech.io', ip: '192.168.1.104', status: 'active', sslStatus: 'valid', sslExpiry: '2025-09-22', domainExpiry: '2027-04-10', diskUsage: 5600, diskQuota: 20000, bandwidth: 89.3, createdAt: '2024-04-10', lastUpdated: '2025-01-28' },
  { id: '6', name: 'web-corporativa.es', ip: '192.168.1.105', status: 'pending', sslStatus: 'valid', sslExpiry: '2025-07-15', domainExpiry: '2026-06-15', diskUsage: 120, diskQuota: 10000, bandwidth: 2.1, createdAt: '2025-01-20', lastUpdated: '2025-01-28' },
];

export const mockServerStats = {
  cpuUsage: 23, ramUsage: 6.2, ramTotal: 16, diskUsage: 180, diskTotal: 500,
  uptime: '45 días, 12 horas', hostname: 'srv-plesk-01.ejemplo.es',
  os: 'Ubuntu 22.04 LTS', pleskVersion: 'Plesk Obsidian 18.0.60',
};

/** Muestras que terminan ahora: 24 h cada 5 min o 7 días en tramos de 30 min (CPU entre 10 % y 30 %; RAM actual 38,8 %) */
export function mockServerHistory(range: '24h' | '7d' = '24h') {
  const step = range === '24h' ? 5 * 60 * 1000 : 30 * 60 * 1000;
  const count = range === '24h' ? 288 : 336;
  const now = Date.now();
  const samples = Array.from({ length: count }, (_, i) => ({
    t: now - (count - 1 - i) * step,
    cpu: Math.round(200 + 100 * Math.sin(i / 20)) / 10,
    ...(range === '7d' ? { cpuMax: 45 } : {}),
    ram: i === count - 1 ? 38.8 : 38 + (i % 10) / 10,
    disk: 36,
  }));
  return { range, intervalMs: 5 * 60 * 1000, sampling: true, samples };
}

/** Registro de acciones: la más reciente hace 5 min (IP de documentación) */
export function mockServerActivity() {
  const now = Date.now();
  const MIN = 60 * 1000;
  return {
    available: true,
    events: [
      { id: 12, type: 'updated', time: now - 5 * MIN, class: 'dns_zone', objectId: 'tienda-online.com', user: 'admin', host: '203.0.113.24' },
      { id: 11, type: 'created', time: now - 3 * 60 * MIN, class: 'mailname', objectId: 'info@startup-tech.io', user: 'cliente-web', host: '192.0.2.77' },
      { id: 10, type: 'deleted', time: now - 2 * 24 * 60 * MIN, class: 'db', objectId: 'wp_pruebas', user: 'admin', host: '198.51.100.9' },
    ],
  };
}

export const mockLogSources = [
  { id: '1', name: 'nginx', path: '/var/log/nginx/error.log' },
  { id: '2', name: 'Plesk', path: '/var/log/plesk/panel.log' },
];

/** Final de cada log: nginx con un error, un aviso y una nota; Plesk con una sola línea */
export function mockLogTail(id: string) {
  const source = mockLogSources.find((s) => s.id === id) ?? mockLogSources[0];
  const lines =
    source.id === '2'
      ? [{ text: '[2026-12-18 10:00:00.000] 2817:6763 ERR [panel] Unable to connect to the license server', level: 'error' }]
      : [
          { text: '2026/12/18 10:05:00 [error] 1204#0: *8812 open() "/var/www/favicon.ico" failed', level: 'error' },
          { text: '2026/12/18 10:04:00 [warn] 1204#0: an upstream response is buffered', level: 'warning' },
          { text: '2026/12/18 10:03:00 [notice] 1200#0: signal process started', level: 'info' },
        ];
  return { ...source, available: true, size: 48213, modifiedAt: Date.now() - 3 * 60 * 1000, truncated: true, lines };
}

export const mockUser = { login: 'admin', name: 'admin', email: null, type: 'admin', company: null };
export const mockConfig = { pleskPanelBase: null, sshHost: null };
export const mockClients: unknown[] = [];
/** Avisos por correo y Telegram sin configurar (lo normal en desarrollo) */
export const mockPrimaryServer = {
  id: 'principal',
  name: 'Servidor principal',
  url: 'https://srv-plesk-01.ejemplo.es:8443',
  primary: true,
  user: 'admin',
  hasXmlApi: true,
  insecureTls: false,
  expectedStopped: [],
  expectedInactive: [],
};

export const mockAlertsDisabled = {
  enabled: false,
  channels: [],
  settings: { diskPercent: 90, ramPercent: 95, sslDays: 14, remindHours: 24 },
  serverChecks: false,
  lastSslCheckAt: null,
  history: [],
  active: [],
};

export const mockWordPressDisabled = {
  configured: false,
  scanning: false,
  lastScanAt: null,
  nextScanAt: null,
  error: null,
  sites: null,
};

/** Plugins de WordPress sin leer todavía */
export const mockPluginsEmpty = {
  inventoryAt: null,
  refreshing: false,
  refreshError: null,
  sites: 0,
  uploadProblem: null,
  maxZipBytes: 100 * 1024 * 1024,
  job: null,
};

/** Intercepta /api/* y devuelve respuestas mock. Llamar en beforeEach. */
export async function setupApiMock(page: Page) {
  await page.route('**/api/domains**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockDomains) })
  );
  await page.route('**/api/server**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockServerStats) })
  );
  // Registrado después de /api/server**: en Playwright gana la última ruta que coincide
  await page.route('**/api/servers', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ servers: [mockPrimaryServer] }) })
  );
  await page.route('**/api/server/history**', (route) => {
    const range = new URL(route.request().url()).searchParams.get('range') === '7d' ? '7d' : '24h';
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockServerHistory(range)) });
  });
  await page.route('**/api/server/wordpress**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockWordPressDisabled) })
  );
  await page.route('**/api/server/wordpress/plugins**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockPluginsEmpty) })
  );
  await page.route('**/api/server/activity**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockServerActivity()) })
  );
  await page.route('**/api/server/logs**', (route) => {
    const match = new URL(route.request().url()).pathname.match(/\/api\/server\/logs\/([^/]+)$/);
    const body = match ? mockLogTail(match[1]) : { sources: mockLogSources };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/api/user**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockUser) })
  );
  await page.route('**/api/config**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockConfig) })
  );
  await page.route('**/api/clients**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockClients) })
  );
  await page.route('**/api/alerts**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockAlertsDisabled) })
  );
  await page.route('**/api/health**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }) })
  );
}
