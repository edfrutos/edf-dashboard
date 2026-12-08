import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

test.describe('Notificaciones SSL', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/');
  });

  test('la campana cuenta y lista los certificados con alerta', async ({ page }) => {
    // El mock tiene un certificado por vencer (tienda-online.com) y uno vencido (proyecto-antiguo.org).
    const bell = page.getByRole('button', { name: 'Notificaciones: 2 alertas SSL' });
    await expect(bell).toBeVisible({ timeout: 10000 });
    await bell.click();

    const items = page.getByRole('menuitem');
    // El vencido va primero: es más grave.
    await expect(items.nth(0)).toContainText('proyecto-antiguo.org');
    await expect(items.nth(0)).toContainText('Certificado vencido');
    await expect(items.nth(1)).toContainText('tienda-online.com');
    await expect(page.getByText('No hay notificaciones nuevas')).toHaveCount(0);
  });

  test('una alerta abre SSL filtrado por ese dominio', async ({ page }) => {
    await page.getByRole('button', { name: /Notificaciones: 2 alertas SSL/ }).click();
    await page.getByRole('menuitem', { name: /tienda-online\.com/ }).click();

    await expect(page).toHaveURL(/\/ssl\?q=tienda-online\.com/);
    await expect(page.getByRole('searchbox').or(page.getByPlaceholder(/buscar/i)).last()).toHaveValue('tienda-online.com');
    await expect(page.getByText('empresa-ejemplo.es')).toHaveCount(0);
  });

  test('sin alertas no hay contador', async ({ page }) => {
    await page.route('**/api/domains**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    await page.reload();
    const bell = page.getByRole('button', { name: 'Notificaciones', exact: true });
    await expect(bell).toBeVisible({ timeout: 10000 });
    await bell.click();
    await expect(page.getByText('No hay notificaciones nuevas')).toBeVisible();
  });
});
