import { test, expect } from '@playwright/test';
import { mockAlertsDisabled, setupApiMock } from './fixtures/api-mock';

const enabled = {
  ...mockAlertsDisabled,
  enabled: true,
  serverChecks: true,
  channels: [
    { name: 'telegram', target: 'chat 123456' },
    { name: 'email', target: 'yo@example.com' },
  ],
  active: [
    { key: 'disk', severity: 'warning', title: 'Disco al 92 %', detail: 'umbral 90 %', since: Date.now() - 3600_000, notified: true },
  ],
  history: [
    {
      at: Date.now() - 3600_000,
      kind: 'alert',
      lines: ['🟠 Disco al 92 % — umbral 90 %'],
      results: [{ channel: 'telegram', ok: true }, { channel: 'email', ok: true }],
      attempts: 1,
    },
  ],
};

test.describe('Avisos por correo y Telegram (Configuración)', () => {
  test('sin canales explica cómo activarlos', async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/configuracion');
    const card = page.getByText('Avisos por correo y Telegram').locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
    await expect(card).toContainText('Desactivados');
    await expect(card).toContainText('TELEGRAM_BOT_TOKEN');
    await expect(page.getByRole('button', { name: 'Enviar mensaje de prueba' })).toHaveCount(0);
  });

  test('con canales muestra destinos y avisos activos, y envía una prueba con la cabecera anti-CSRF', async ({ page }) => {
    await setupApiMock(page);
    await page.route('**/api/alerts', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(enabled) }),
    );
    let testHeader: string | null = null;
    await page.route('**/api/alerts/test', (route) => {
      testHeader = route.request().headers()['x-edf-request'] ?? null;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ results: [{ channel: 'telegram', ok: true }, { channel: 'email', ok: false, error: 'Connection refused' }] }),
      });
    });
    await page.goto('/configuracion');

    const channels = page.getByRole('list', { name: 'Canales de aviso' });
    await expect(channels).toContainText('Telegram');
    await expect(channels).toContainText('chat 123456');
    await expect(channels).toContainText('yo@example.com');
    await expect(page.getByRole('list', { name: 'Avisos activos' })).toContainText('Disco al 92 %');
    const sent = page.getByRole('list', { name: 'Mensajes enviados' });
    await expect(sent).toContainText('🟠 Disco al 92 % — umbral 90 %');
    await expect(sent).toContainText('Telegram: enviado · Correo: enviado');

    await page.getByRole('button', { name: 'Enviar mensaje de prueba' }).click();
    await expect(page.getByText('Algún canal ha fallado')).toBeVisible();
    await expect(page.getByText('Telegram: enviado · Correo: falló (Connection refused)')).toBeVisible();
    expect(testHeader).toBe('1');
  });
});
