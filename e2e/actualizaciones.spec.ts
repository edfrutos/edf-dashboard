import { test, expect } from '@playwright/test';
import { mockWordPressDisabled, setupApiMock } from './fixtures/api-mock';

const HOUR = 3600_000;

const plugin = (name: string, version: string, updateVersion: string, over = {}) => ({
  type: 'plugin',
  slug: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  version,
  updateVersion,
  status: 'active',
  available: true,
  ...over,
});

const site = (id: number, host: string, updates: unknown[]) => ({ id, url: `https://${host}`, host, name: host, version: '7.2', ok: true, checked: 30, items: [], updates });

const scanned = {
  ...mockWordPressDisabled,
  configured: true,
  lastScanAt: Date.now() - 2 * HOUR,
  nextScanAt: Date.now() + 10 * HOUR,
  sites: [
    site(9, 'edefrutos2023.xyz', [
      plugin('Divi Mega Menu', '3.7.0', '3.7.2'),
      plugin('WP Rocket', '3.21.2', '3.24.4'),
      plugin('ARMember', '7.8', '8.0', { available: false }),
      plugin('Divi', '4.27.4', '4.27.5', { type: 'theme', slug: 'Divi' }),
      plugin('Hello Dolly', '1.7.1', '1.7.2', { status: 'inactive' }),
    ]),
    site(10, 'efjdefrutos.com', [plugin('WP Media folder', '6.3.2', '6.3.4')]),
    site(11, 'limpio.es', []),
  ],
};

test.describe('Actualizaciones de WordPress (panel principal)', () => {
  test('resume y lista lo pendiente de cada web', async ({ page }) => {
    await setupApiMock(page);
    await page.route('**/api/server/wordpress', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(scanned) }));
    await page.goto('/');
    const card = page.locator('[data-widget="updates"]');
    await expect(card.getByText('5 actualizaciones en 2 webs (4 en plugins o temas activos), y 1 que exige un PHP o un WordPress más recientes.')).toBeVisible();
    await expect(card.getByRole('region')).toHaveCount(2);
    await expect(card.getByRole('region').first()).toHaveAttribute('aria-label', 'edefrutos2023.xyz');
    await expect(card.getByRole('button', { name: 'Ver 1 más' })).toBeVisible();
    await card.screenshot({ path: test.info().outputPath('actualizaciones.png') });
    await card.getByRole('link', { name: /Servidor/ }).click();
    await expect(page).toHaveURL(/\/servidor$/);
  });
});
