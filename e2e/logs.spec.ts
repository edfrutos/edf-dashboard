import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

test.describe('Registros del servidor', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/servidor');
    await expect(page.getByText('Datos en vivo desde Plesk')).toBeVisible({ timeout: 10000 });
  });

  const lines = (page: import('@playwright/test').Page) =>
    page.getByRole('list', { name: /Líneas del registro/ }).getByRole('listitem');

  test('muestra el final del primer log y filtra los errores', async ({ page }) => {
    await expect(page.getByText('Últimas 200 líneas de /var/log/nginx/error.log')).toBeVisible();
    await expect(lines(page)).toHaveCount(3);
    await page.getByRole('tab', { name: 'Solo errores' }).click();
    await expect(lines(page)).toHaveCount(1);
    await expect(lines(page).first()).toContainText('open()');
  });

  test('cambia de fichero de log', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Fichero de log' }).click();
    await page.getByRole('option', { name: 'Plesk' }).click();
    await expect(page.getByText('Últimas 200 líneas de /var/log/plesk/panel.log')).toBeVisible();
    await expect(lines(page)).toHaveCount(1);
    await expect(lines(page).first()).toContainText('license server');
  });
});
