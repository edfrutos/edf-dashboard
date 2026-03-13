import { test, expect } from '@playwright/test';
import { setupApiMock, mockDomains } from './fixtures/api-mock';

test.describe('Página Dominios', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMock(page);
    await page.goto('/dominios');
  });

  test('muestra lista de dominios con datos mock', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Dominios' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('empresa-ejemplo.es')).toBeVisible();
    await expect(page.getByText('tienda-online.com')).toBeVisible();
  });

  test('búsqueda filtra dominios', async ({ page }) => {
    await page.getByPlaceholder('Buscar dominio...').fill('empresa');
    await expect(page.getByText('empresa-ejemplo.es')).toBeVisible();
    await expect(page.getByText('tienda-online.com')).not.toBeVisible();
  });

  test('cambia entre vista tarjetas y tabla', async ({ page }) => {
    await page.getByRole('tab', { name: /tabla/i }).click();
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'empresa-ejemplo.es' })).toBeVisible();

    await page.getByRole('tab', { name: /tarjetas/i }).click();
    await expect(page.getByText('empresa-ejemplo.es').first()).toBeVisible();
  });

  test('filtro por estado reduce la lista', async ({ page }) => {
    const activeCount = mockDomains.filter((d) => d.status === 'active').length;
    await page.getByRole('combobox').first().click();
    await page.getByRole('option', { name: 'Activo', exact: true }).click();
    await expect(page.getByText(new RegExp(`${activeCount}.*dominios`))).toBeVisible({ timeout: 5000 });
  });
});
