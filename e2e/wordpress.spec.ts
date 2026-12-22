import { test, expect } from '@playwright/test';
import { mockWordPressDisabled, setupApiMock } from './fixtures/api-mock';

const HOUR = 3600_000;

const scanned = (over = {}) => ({
  ...mockWordPressDisabled,
  configured: true,
  lastScanAt: Date.now() - HOUR,
  nextScanAt: Date.now() + 11 * HOUR,
  sites: [
    {
      id: 9,
      url: 'https://edefrutos2023.xyz',
      host: 'edefrutos2023.xyz',
      name: 'EDF Network',
      version: '7.2',
      ok: true,
      checked: 42,
      items: [
        {
          type: 'plugin',
          slug: 'wp-rocket',
          name: 'WP Rocket',
          version: '3.21.2',
          status: 'inactive',
          fixedIn: '3.24.4',
          unpatched: false,
          vulns: [
            { id: 'a1', title: 'WP Rocket < 3.24.2 - Remote Code Execution', rating: 'Critical', score: 9.8, cve: 'CVE-2026-125812', link: 'https://www.wordfence.com/threat-intel/vulnerabilities/id/a1', published: '2026-11-23 00:00:00' },
            { id: 'a2', title: 'WP Rocket < 3.23.5 - Denial of Service', rating: 'High', score: 7.5, cve: null, link: null, published: null },
            { id: 'a3', title: 'WP Rocket <= 3.24.3 - XSS', rating: 'High', score: 7.2, cve: null, link: null, published: null },
            { id: 'a4', title: 'WP Rocket < 3.24.4 - Content Injection', rating: 'Medium', score: 5.3, cve: null, link: null, published: null },
          ],
        },
      ],
    },
    { id: 12, url: 'https://ejemplo.es', host: 'ejemplo.es', name: 'Blog', version: '6.9', ok: false, error: 'Error establishing a database connection', checked: 0, items: [] },
    { id: 13, url: 'https://limpio.es', host: 'limpio.es', name: 'Limpio', version: '7.2', ok: true, checked: 10, items: [] },
  ],
  ...over,
});

const fulfill = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('Vulnerabilidades de WordPress (/servidor)', () => {
  test('sin clave explica cómo activarlo y no ofrece comprobar', async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/servidor');
    const card = page.getByRole('heading', { name: 'Vulnerabilidades de WordPress' }).locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
    await expect(card).toContainText('WORDFENCE_API_KEY');
    await expect(card.getByRole('button', { name: 'Comprobar ahora' })).toHaveCount(0);
  });

  test('lista lo vulnerable por web, con la versión que lo corrige, y comprueba con la cabecera anti-CSRF', async ({ page }) => {
    await setupApiMock(page);
    let status = scanned();
    await page.route('**/api/server/wordpress', (route) => route.fulfill(fulfill(status)));
    let scanHeader: string | null = null;
    await page.route('**/api/server/wordpress/scan', (route) => {
      scanHeader = route.request().headers()['x-edf-request'] ?? null;
      status = { ...status, scanning: true };
      return route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ started: true, status }) });
    });
    await page.goto('/servidor');

    const card = page.getByRole('heading', { name: 'Vulnerabilidades de WordPress' }).locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
    await expect(card).toContainText('1 programa vulnerable en 3 webs: 1 crítica');
    const site = card.getByRole('region', { name: 'edefrutos2023.xyz' });
    await expect(site).toContainText('WP Rocket 3.21.2');
    await expect(site).toContainText('Plugin · desactivado');
    await expect(site).toContainText('Actualiza a 3.24.4 o posterior');
    await expect(site.getByRole('link', { name: /Remote Code Execution/ })).toHaveAttribute('href', 'https://www.wordfence.com/threat-intel/vulnerabilities/id/a1');
    await expect(site).not.toContainText('Content Injection');
    await site.getByRole('button', { name: 'Ver 1 más' }).click();
    await expect(site).toContainText('Content Injection');
    await expect(card.getByRole('region', { name: 'ejemplo.es' })).toContainText('No se pudieron leer sus plugins');
    await expect(card.getByRole('region', { name: 'limpio.es' })).toHaveCount(0);
    await expect(card).toContainText('CVE® © The MITRE Corporation');

    await card.getByRole('button', { name: 'Comprobar ahora' }).click();
    await expect(card.getByRole('button', { name: 'Comprobando…' })).toBeDisabled();
    expect(scanHeader).toBe('1');
  });

  test('sin nada vulnerable lo dice; un fallo posterior se muestra sin perder el resultado anterior', async ({ page }) => {
    await setupApiMock(page);
    const body = scanned({
      sites: [{ id: 13, url: 'https://limpio.es', host: 'limpio.es', name: 'Limpio', version: '7.2', ok: true, checked: 10, items: [] }],
      error: { at: Date.now(), message: 'Wordfence limita las descargas: se reintentará más tarde' },
    });
    await page.route('**/api/server/wordpress', (route) => route.fulfill(fulfill(body)));
    await page.goto('/servidor');
    const card = page.getByRole('heading', { name: 'Vulnerabilidades de WordPress' }).locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
    await expect(card).toContainText('Sin vulnerabilidades conocidas en 1 web (10 programas revisados)');
    await expect(card).toContainText('Wordfence limita las descargas');
    await expect(card).toContainText('Se muestra la anterior');
  });
});
