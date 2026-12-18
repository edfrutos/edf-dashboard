import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

test.describe('Actividad reciente del servidor', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/servidor');
    await expect(page.getByText('Datos en vivo desde Plesk')).toBeVisible({ timeout: 10000 });
  });

  test('lista las últimas acciones del Registro de acciones', async ({ page }) => {
    await expect(page.getByText('Últimas acciones del Registro de acciones de Plesk (3)')).toBeVisible();
    const rows = page.getByRole('table').filter({ hasText: 'Cuándo' }).getByRole('row');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1)).toContainText('hace 5 min');
    await expect(rows.nth(1)).toContainText('Modificación');
    await expect(rows.nth(1)).toContainText('Zona DNS');
    await expect(rows.nth(1)).toContainText('tienda-online.com');
    await expect(rows.nth(3)).toContainText('Eliminación');
  });

  test('filtra por usuario', async ({ page }) => {
    await page.getByRole('searchbox', { name: 'Filtrar actividad' }).fill('cliente-web');
    const rows = page.getByRole('table').filter({ hasText: 'Cuándo' }).getByRole('row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('info@startup-tech.io');
  });
});
