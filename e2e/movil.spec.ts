import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

const PAGES = ['/', '/dominios', '/ssl', '/servidor', '/configuracion', '/perfil', '/ayuda'];

test.describe('Pantallas estrechas', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
  });

  for (const path of PAGES) {
    test(`${path} usa todo el ancho y no se desborda`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      const main = await page.locator('main').boundingBox();
      expect(main).toMatchObject({ x: 0, width: 360 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    });
  }

  test('el menú se abre con el botón y se cierra al navegar, con Escape y al ensanchar', async ({ page }) => {
    await page.goto('/');
    const open = page.getByRole('button', { name: 'Abrir menú' });
    const menu = page.getByRole('dialog', { name: 'Menú' });

    await open.click();
    await menu.getByRole('link', { name: 'Configuración' }).click();
    await expect(page).toHaveURL(/\/configuracion$/);
    await expect(menu).toBeHidden();

    await open.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(open).toBeFocused();

    await open.click();
    await expect(menu).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(menu).toBeHidden();
    await expect(open).toBeHidden();
    await expect(page.getByRole('complementary').getByRole('link', { name: 'Servidor' })).toBeVisible();
  });

  test('el diálogo de SSH se abre encima del menú', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).click();
    await page.getByRole('dialog', { name: 'Menú' }).getByTitle('Conectar por SSH').click();
    await expect(page.getByRole('dialog', { name: 'Terminal SSH' })).toContainText('PLESK_PUBLIC_URL');
  });
});
