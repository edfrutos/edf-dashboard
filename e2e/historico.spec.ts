import { test, expect } from '@playwright/test';
import { setupApiMock } from './fixtures/api-mock';

test.describe('Histórico de métricas del servidor', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/servidor');
    await expect(page.getByText('Datos en vivo desde Plesk')).toBeVisible({ timeout: 10000 });
  });

  test('dibuja CPU, RAM y disco de las últimas 24 horas', async ({ page }) => {
    for (const metric of ['CPU', 'RAM', 'Disco']) {
      const chart = page.getByRole('region', { name: `Histórico de ${metric}` });
      // Con un uso constante (el disco suele serlo) la curva es una recta sin alto: se comprueba que tiene trazado
      await expect(chart.locator('.recharts-area-curve')).toHaveAttribute('d', /^M[\d.]+,[\d.]+/);
    }
    await expect(page.getByRole('region', { name: 'Histórico de RAM' })).toContainText('Actual 38,8 %');
    await expect(page.getByText('Uso en %, una muestra cada 5 min')).toBeVisible();
  });

  test('el tooltip muestra la fecha y el valor al pasar el ratón', async ({ page }) => {
    const ram = page.getByRole('region', { name: 'Histórico de RAM' });
    const surface = ram.locator('.recharts-surface');
    const box = (await surface.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
    // Fecha con hora y el valor en %
    await expect(ram.locator('.recharts-tooltip-wrapper')).toContainText(/\d{2}:\d{2}.*RAM\s*\d+(,\d)? %/);
  });

  test('cambia a 7 días con el pico de CPU de cada tramo', async ({ page }) => {
    await page.getByRole('tab', { name: '7 días' }).click();
    await expect(page.getByText('(media de cada media hora)')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Histórico de CPU' })).toContainText('Máx 45 %');
  });
});
