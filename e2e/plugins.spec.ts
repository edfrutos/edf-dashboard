import { test, expect } from '@playwright/test';
import { mockPluginsEmpty, setupApiMock } from './fixtures/api-mock';

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const listed = { ...mockPluginsEmpty, inventoryAt: Date.now() - 3600_000, sites: 6 };
const found = {
  results: [
    {
      type: 'plugin',
      slug: 'wp-rocket',
      title: 'WP Rocket',
      sites: [
        { id: 1, host: 'efjdev.com', url: 'https://efjdev.com', version: '3.21.2', status: 'inactive' },
        { id: 9, host: 'edefrutos2023.xyz', url: 'https://edefrutos2023.xyz', version: '3.21.2', status: 'active-network' },
      ],
    },
  ],
  failed: [],
};

test.describe('Plugins de WordPress (/servidor)', () => {
  test('busca un plugin, sube el ZIP y enseña el progreso', async ({ page }) => {
    await setupApiMock(page);
    let status: Record<string, unknown> = listed;
    const posts: string[] = [];
    await page.route('**/api/server/wordpress/plugins', (route) => route.fulfill(json(status)));
    await page.route('**/api/server/wordpress/plugins/search**', (route) => route.fulfill(json(found)));
    await page.route('**/api/server/wordpress/plugins/upload', async (route) => {
      posts.push(`upload ${route.request().headers()['x-file-name']}`);
      return route.fulfill(json({ id: 'up', name: 'wp-rocket.zip', size: 4, folders: ['wp-rocket'] }, 201));
    });
    await page.route('**/api/server/wordpress/plugins/update', (route) => {
      const body = route.request().postDataJSON();
      posts.push(`update ${body.siteIds.join(',')} ${body.activate}`);
      const job = {
        id: 'j',
        type: 'plugin',
        slug: 'wp-rocket',
        zipName: 'wp-rocket.zip',
        activate: body.activate,
        startedAt: Date.now(),
        finishedAt: Date.now(),
        sites: [{ id: 9, host: 'edefrutos2023.xyz', url: 'https://edefrutos2023.xyz', state: 'ok', before: '3.21.2', statusBefore: 'active-network', after: '3.24.4', statusAfter: 'active-network', http: 200, message: null }],
      };
      status = { ...listed, job };
      return route.fulfill(json(job, 202));
    });

    await page.goto('/servidor');
    const search = page.getByRole('searchbox', { name: 'Plugin o tema a buscar' });
    await search.fill('rocket');
    await expect(page.getByRole('list', { name: 'Webs con WP Rocket' })).toContainText('activo en la red');

    await page.getByRole('button', { name: /Actualizar con un ZIP/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('ZIP del plugin').setInputFiles({ name: 'wp-rocket.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\x05\x06') });
    await dialog.getByRole('checkbox', { name: /efjdev.com/ }).uncheck();
    await dialog.getByLabel(/Para confirmar/).fill('wp-rocket');
    await dialog.getByRole('button', { name: 'Actualizar en 1 web' }).click();

    await expect(dialog).toBeHidden();
    expect(posts).toEqual(['upload wp-rocket.zip', 'update 9 all']);
    await expect(page.getByRole('region', { name: 'Última actualización' })).toContainText('3.21.2 → 3.24.4');
  });

  test('en móvil la búsqueda y la lista caben sin desbordar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupApiMock(page);
    await page.route('**/api/server/wordpress/plugins', (route) => route.fulfill(json(listed)));
    await page.route('**/api/server/wordpress/plugins/search**', (route) => route.fulfill(json(found)));
    await page.goto('/servidor');
    await page.getByRole('searchbox', { name: 'Plugin o tema a buscar' }).fill('rocket');
    await expect(page.getByRole('button', { name: /Actualizar con un ZIP/ })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
