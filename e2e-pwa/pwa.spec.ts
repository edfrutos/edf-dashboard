import { test, expect } from '@playwright/test';

test.describe('PWA (build de producción con autenticación Basic)', () => {
  test('el manifiesto se lee con credenciales y la app es instalable', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('crossorigin', 'use-credentials');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));

    // Lo que ve Chrome al decidir si ofrece «Instalar»
    const cdp = await context.newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    expect(manifest.errors).toEqual([]);
    expect(JSON.parse(manifest.data!)).toMatchObject({ name: 'EDF Dashboard', display: 'standalone', lang: 'es' });
    expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  });

  test('sin conexión abre con los datos guardados y lo avisa', async ({ page, context }) => {
    await page.goto('/servidor');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    // Con red, la respuesta de /api/config (la usa la barra lateral) queda guardada
    await expect.poll(() => page.evaluate(async () => (await caches.open('api').then((c) => c.keys())).length)).toBeGreaterThan(0);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Servidor', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Sin conexión con el servidor' })).toContainText(
      /últimos datos guardados en este dispositivo \(del /,
    );
    // Lo que no estaba guardado no se hace pasar por datos en vivo
    await expect(page.getByText('Usando datos de ejemplo (API no disponible)')).toBeVisible({ timeout: 15_000 });

    const offline = await page.evaluate(async () => ({
      config: await fetch('/api/config').then((r) => r.status, () => 'falla'),
      health: await fetch('/api/health').then((r) => r.status, () => 'falla'),
    }));
    // La API guardada responde desde la caché; /api/health nunca se guarda
    expect(offline).toEqual({ config: 200, health: 'falla' });

    await context.setOffline(false);
    await page.reload();
    await expect(page.getByText('Sin conexión con el servidor')).toHaveCount(0);
  });
});
