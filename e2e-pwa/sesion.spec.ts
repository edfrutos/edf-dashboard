import { test, expect } from '@playwright/test';

test.describe('Cerrar sesión', () => {
  // Proyecto «sesion», sin httpCredentials: con ellas Playwright respondería solo al 401.
  // La contraseña entra por la URL y la recuerda el navegador, como al escribirla.
  test('el navegador olvida la contraseña y los datos guardados', async ({ page, baseURL }) => {
    const status = () => page.evaluate(() => fetch('/api/config', { cache: 'no-store' }).then((r) => r.status));
    const withPassword = baseURL!.replace('://', '://admin:prueba-pwa@');
    await page.goto(withPassword);
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect.poll(() => page.evaluate(() => caches.has('api'))).toBe(true);
    expect(await status()).toBe(200);

    await page.getByRole('button', { name: 'Mi cuenta' }).click();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    await expect(page.getByRole('heading', { name: 'Sesión cerrada' })).toBeVisible();
    expect(await status()).toBe(401);
    expect(await page.evaluate(() => caches.has('api'))).toBe(false);

    // Al escribir de nuevo la contraseña en esa dirección, se entra en el panel
    await page.goto(page.url().replace('://', '://admin:prueba-pwa@'));
    await expect(page.getByRole('button', { name: 'Mi cuenta' })).toBeVisible();
    await page.goto('/'); // sin la contraseña en la dirección, que impide usar fetch
    expect(await status()).toBe(200);
  });
});
