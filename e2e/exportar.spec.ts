import { test, expect } from '@playwright/test';
import fs from 'fs';
import { setupApiMock } from './fixtures/api-mock';

test.describe('Exportar dominios a CSV', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/dominios');
    await expect(page.getByText('empresa-ejemplo.es').first()).toBeVisible({ timeout: 10000 });
  });

  async function exportCsv(page: import('@playwright/test').Page) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar CSV' }).click(),
    ]);
    const content = fs.readFileSync(await download.path(), 'utf8');
    return { filename: download.suggestedFilename(), lines: content.replace(/^\uFEFF/, '').trim().split('\r\n') };
  }

  test('descarga todos los dominios con cabecera en español', async ({ page }) => {
    const { filename, lines } = await exportCsv(page);
    expect(filename).toMatch(/^dominios-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(lines[0]).toMatch(/^Dominio;Tipo;IP;Estado;SSL;/);
    expect(lines).toHaveLength(1 + 6);
    await expect(page.getByText('6 dominios exportados a CSV')).toBeVisible();
  });

  test('exporta solo lo que coincide con la búsqueda', async ({ page }) => {
    await page.getByRole('searchbox', { name: 'Buscar dominio', exact: true }).fill('tienda');
    const { lines } = await exportCsv(page);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^tienda-online\.com;Principal;192\.168\.1\.101;Activo;Próximo a vencer;2025-02-10;/);
  });
});

test.describe('Exportar métricas del servidor a CSV', () => {
  test('descarga una instantánea con una métrica por fila', async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/servidor');
    await expect(page.getByText('Datos en vivo desde Plesk')).toBeVisible({ timeout: 10000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^servidor-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = fs.readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Apartado;Métrica;Valor;Unidad');
    expect(lines).toContain('General;Servidor;srv-plesk-01.ejemplo.es;');
    expect(lines).toContain('Memoria;Uso;38,8;%');
    await expect(page.getByText('Métricas del servidor exportadas a CSV')).toBeVisible();
  });
});
