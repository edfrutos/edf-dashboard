import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

test.describe('EDF Dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/');
  });

  test('muestra el panel principal con datos mock', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /panel|dashboard/i })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Datos en vivo desde Plesk')).toBeVisible({ timeout: 5000 });
  });

  test('muestra enlaces de navegación en el sidebar', async ({ page }) => {
    await expect(page.getByRole('link', { name: /dashboard/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /dominios/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /ssl/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /servidor/i })).toBeVisible();
  });

  test('navega a Dominios al hacer clic', async ({ page }) => {
    await page.getByRole('link', { name: /dominios/i }).click();
    await expect(page).toHaveURL(/\/dominios/);
    await expect(page.getByRole('heading', { name: 'Dominios' })).toBeVisible();
  });

  test('navega a SSL al hacer clic', async ({ page }) => {
    await page.getByRole('link', { name: /ssl/i }).first().click();
    await expect(page).toHaveURL(/\/ssl/);
  });

  test('navega a Servidor al hacer clic', async ({ page }) => {
    await page.getByRole('link', { name: /servidor/i }).click();
    await expect(page).toHaveURL(/\/servidor/);
    await expect(page.getByRole('heading', { name: 'Estado del Servidor' })).toBeVisible({ timeout: 5000 });
  });
});
