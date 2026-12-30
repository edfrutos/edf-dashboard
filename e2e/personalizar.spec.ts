import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

test.describe('Panel personalizable', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/');
    await expect(page.getByText('Datos en vivo desde Plesk')).toBeVisible({ timeout: 10000 });
  });

  const widgets = (page: import('@playwright/test').Page) => page.locator('[data-widget]');

  test('por defecto muestra resumen, dominios, servidor y actualizaciones', async ({ page }) => {
    await expect(widgets(page)).toHaveCount(4);
    expect(await widgets(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-widget')))).toEqual(['stats', 'domains', 'server', 'updates']);
  });

  test('añade el histórico, oculta el servidor y lo recuerda al recargar', async ({ page }) => {
    await page.getByRole('button', { name: 'Personalizar' }).click();
    await page.getByRole('button', { name: 'Mostrar Histórico' }).click();
    await page.getByRole('button', { name: 'Ocultar Estado del servidor' }).click();
    await page.getByRole('button', { name: 'Subir Histórico' }).click();
    await page.getByRole('button', { name: 'Listo' }).click();

    const order = () => widgets(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-widget')));
    expect(await order()).toEqual(['stats', 'domains', 'history', 'updates']);
    await expect(page.getByRole('region', { name: 'Histórico de CPU' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('region', { name: 'Histórico de CPU' })).toBeVisible();
    expect(await order()).toEqual(['stats', 'domains', 'history', 'updates']);

    // Restablecer vuelve al panel de siempre
    await page.getByRole('button', { name: 'Personalizar' }).click();
    await page.getByRole('button', { name: 'Restablecer' }).click();
    await page.getByRole('button', { name: 'Listo' }).click();
    expect(await order()).toEqual(['stats', 'domains', 'server', 'updates']);
  });

  test('recuerda la vista de tabla de los dominios', async ({ page }) => {
    await page.getByRole('tab', { name: 'Tabla' }).click();
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Tabla' })).toHaveAttribute('data-state', 'active');
  });
});
