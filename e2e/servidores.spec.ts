import { test, expect } from '@playwright/test';
import { mockPrimaryServer, setupApiMock } from './fixtures/api-mock';

const second = { ...mockPrimaryServer, id: 's0123456789ab', name: 'Tienda', url: 'https://tienda.ejemplo.es:8443', primary: false };

test('añadir un servidor, cambiar a él y quitarlo', async ({ page }) => {
  await setupApiMock(page);
  const servers = [mockPrimaryServer];
  const bodies: Record<string, unknown>[] = [];
  await page.route('**/api/servers', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { servers } });
    expect(req.headers()['x-edf-request']).toBe('1');
    const body = req.postDataJSON();
    bodies.push(body);
    if (body.apiKey === 'mala') return route.fulfill({ status: 422, json: { message: 'Plesk rechaza la API key' } });
    servers.push(second);
    return route.fulfill({ status: 201, json: { server: second } });
  });
  await page.route(`**/api/servers/${second.id}`, (route) => {
    servers.pop();
    return route.fulfill({ json: { ok: true } });
  });
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('server=')) asked.push(new URL(r.url()).pathname);
  });

  await page.goto('/configuracion');
  const selector = page.getByRole('combobox', { name: 'Servidor' });
  await expect(page.getByRole('list', { name: 'Servidores' })).toContainText('Servidor principal');
  await expect(selector).toHaveCount(0);

  await page.getByRole('button', { name: 'Añadir servidor' }).click();
  const dialog = page.getByRole('dialog', { name: 'Añadir servidor' });
  await dialog.getByLabel('Nombre').fill('Tienda');
  await dialog.getByLabel('Dirección de Plesk').fill(second.url);
  await dialog.getByLabel('API key').fill('mala');
  await dialog.getByRole('button', { name: 'Probar y guardar' }).click();
  await expect(dialog.getByRole('alert')).toContainText('rechaza la API key');
  await expect(dialog.getByRole('button', { name: 'Guardar de todos modos' })).toBeVisible();
  await dialog.getByLabel('API key').fill('buena');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Probar y guardar' }).click();
  await expect(dialog).toBeHidden();
  expect(bodies.map((b) => b.force)).toEqual([false, false]);

  await selector.click();
  await page.getByRole('option', { name: 'Tienda' }).click();
  await expect(selector).toContainText('Tienda');
  await expect.poll(() => asked).toEqual(expect.arrayContaining(['/api/server', '/api/domains', '/api/config', '/api/clients']));
  await page.reload();
  await expect(selector).toContainText('Tienda');

  await page.getByRole('button', { name: 'Quitar Tienda' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Quitar' }).click();
  await expect(selector).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Servidores' })).not.toContainText('Tienda');
});

test('en el móvil una barra indica qué servidor se ve', async ({ page }) => {
  await setupApiMock(page);
  await page.route('**/api/servers', (route) => route.fulfill({ json: { servers: [mockPrimaryServer, second] } }));
  await page.addInitScript((id) => localStorage.setItem('edf-dashboard:server', id), second.id);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/dominios');
  await expect(page.getByText('Tienda', { exact: true }).filter({ visible: true })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
