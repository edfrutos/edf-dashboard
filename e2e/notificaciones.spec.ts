import { test, expect, type Page } from '@playwright/test';
import { mockServerStats, setupApiMock } from './fixtures/api-mock';

/** Fecha YYYY-MM-DD a `days` días de hoy: las pruebas no caducan con el calendario. */
function inDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const base = {
  ip: '192.0.2.1', status: 'active', sslStatus: 'valid', sslExpiry: inDays(200), domainExpiry: inDays(400),
  diskUsage: 1, diskQuota: 10, bandwidth: 0, createdAt: '2024-01-01', lastUpdated: '2024-01-01',
};

const domains = [
  { ...base, id: '1', name: 'correcto.es' },
  { ...base, id: '2', name: 'tienda-online.com', sslStatus: 'expiring', sslExpiry: inDays(12) },
  { ...base, id: '3', name: 'proyecto-antiguo.org', status: 'inactive', sslStatus: 'expired', sslExpiry: inDays(-20) },
  { ...base, id: '4', name: 'renovar.es', domainExpiry: inDays(5) },
  { ...base, id: '5', name: 'aparcado.es', status: 'inactive', expectedInactive: true, sslStatus: 'expired', sslExpiry: inDays(-5) },
];

const services = [
  { id: 'web', title: 'Web Server (Apache)', state: 'running' },
  { id: 'smtp', title: 'SMTP Server (Postfix)', state: 'stopped' },
  { id: 'fail2ban', title: 'Fail2Ban', state: 'stopped', expectedStopped: true },
];

async function mockData(page: Page, { domainsBody = domains, server = { ...mockServerStats, services } } = {}) {
  await setupApiMock(page);
  await page.route('**/api/domains**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(domainsBody) }),
  );
  await page.route('**/api/server**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(server) }),
  );
}

test.describe('Notificaciones', () => {
  test('la campana reúne servicios, SSL y dominios, con los críticos primero', async ({ page }) => {
    await mockData(page);
    await page.goto('/');
    const bell = page.getByRole('button', { name: 'Notificaciones: 5 avisos' });
    await expect(bell).toBeVisible({ timeout: 10000 });
    await bell.click();

    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(5);
    await expect(items.nth(0)).toContainText('SMTP Server (Postfix)');
    await expect(items.nth(0)).toContainText('Servicio detenido');
    await expect(items.nth(1)).toContainText('proyecto-antiguo.org');
    await expect(items.nth(1)).toContainText('Certificado vencido hace 20 días');
    await expect(items.nth(2)).toContainText('El certificado vence en 12 días');
    await expect(items.nth(3)).toContainText('proyecto-antiguo.org');
    await expect(items.nth(3)).toContainText('Dominio suspendido o desactivado en Plesk');
    await expect(items.nth(4)).toContainText('renovar.es');
    await expect(items.nth(4)).toContainText('El dominio caduca en 5 días');
    // Ni el servicio detenido a propósito ni el dominio inactivo a propósito (ni su SSL) avisan
    await expect(page.getByRole('menu')).not.toContainText('Fail2Ban');
    await expect(page.getByRole('menu')).not.toContainText('aparcado.es');
  });

  test('cada aviso lleva a su página de detalle', async ({ page }) => {
    await mockData(page);
    await page.goto('/');
    const bell = page.getByRole('button', { name: /^Notificaciones: \d+ avisos?$/ });

    await bell.click();
    await page.getByRole('menuitem', { name: /tienda-online\.com/ }).click();
    await expect(page).toHaveURL(/\/ssl\?q=tienda-online\.com/);
    await expect(page.getByText('correcto.es')).toHaveCount(0);

    await bell.click();
    await page.getByRole('menuitem', { name: /renovar\.es/ }).click();
    await expect(page).toHaveURL(/\/dominios\?q=renovar\.es/);

    await bell.click();
    await page.getByRole('menuitem', { name: /Postfix/ }).click();
    await expect(page).toHaveURL(/\/servidor$/);
  });

  test('sin avisos no hay contador', async ({ page }) => {
    await mockData(page, { domainsBody: [domains[0]], server: { ...mockServerStats, services: [services[0]] } });
    await page.goto('/');
    const bell = page.getByRole('button', { name: 'Notificaciones', exact: true });
    await expect(bell).toBeVisible({ timeout: 10000 });
    await bell.click();
    await expect(page.getByText('No hay notificaciones nuevas')).toBeVisible();
  });

  test('si la API del servidor falla lo dice, sin ocultar el resto de avisos', async ({ page }) => {
    await mockData(page);
    await page.route('**/api/server**', (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/');
    const bell = page.getByRole('button', { name: 'Notificaciones: 4 avisos' });
    await expect(bell).toBeVisible({ timeout: 15000 });
    await bell.click();
    await expect(page.getByText('No se pudo comprobar el estado de los servicios del servidor.')).toBeVisible();
  });
});
