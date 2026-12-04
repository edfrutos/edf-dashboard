import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

/** Regresión del enrutado (React Router): rutas directas, 404, búsqueda y enlace activo. */
test.describe('Rutas', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
  });

  for (const [path, heading] of [
    ['/configuracion', 'Configuración'],
    ['/perfil', 'Mi Cuenta'],
    ['/ayuda', 'Ayuda'],
  ] as const) {
    test(`carga ${path} por URL directa`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    });
  }

  test('una ruta inexistente muestra la página 404', async ({ page }) => {
    await page.goto('/no-existe');
    await expect(page.getByRole('heading', { level: 1, name: '404' })).toBeVisible();
  });

  test('la búsqueda del encabezado lleva a Dominios con ?q', async ({ page }) => {
    await page.goto('/');
    const search = page.getByPlaceholder('Buscar dominios...');
    await search.fill('tienda');
    await search.press('Enter');
    await expect(page).toHaveURL(/\/dominios\?q=tienda$/);
    await expect(page.getByText('tienda-online.com').first()).toBeVisible();
    await expect(page.getByText('blog-personal.net')).toHaveCount(0);
  });

  test('?q en la URL filtra Dominios al cargar y sobrevive a atrás/adelante', async ({ page }) => {
    await page.goto('/dominios?q=blog');
    await expect(page.getByText('blog-personal.net').first()).toBeVisible();
    await expect(page.getByText('tienda-online.com')).toHaveCount(0);

    await page.getByRole('link', { name: /servidor/i }).click();
    await expect(page).toHaveURL(/\/servidor$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/dominios\?q=blog$/);
    await expect(page.getByText('blog-personal.net').first()).toBeVisible();
  });

  test('el enlace del menú lateral de la página actual queda activo', async ({ page }) => {
    await page.goto('/ssl');
    await expect(page.getByRole('link', { name: /ssl/i }).first()).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('link', { name: /dominios/i })).not.toHaveAttribute('aria-current', 'page');
  });
});
