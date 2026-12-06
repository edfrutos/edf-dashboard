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

test.describe('Paginación de Dominios', () => {
  test('cambiar la búsqueda vuelve a la página 1', async ({ page }) => {
    await setupApiMock(page);
    // 45 dominios → 3 páginas de 20 (la ruta registrada después tiene prioridad)
    const many = Array.from({ length: 45 }, (_, i) => ({
      ...mockDomains[0],
      id: String(100 + i),
      name: `dominio-${String(i + 1).padStart(2, '0')}.es`,
    }));
    await page.route('**/api/domains**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(many) })
    );
    await page.goto('/dominios');
    await expect(page.getByText('dominio-01.es')).toBeVisible();

    await page.getByRole('button', { name: '3', exact: true }).click();
    await expect(page.getByText('dominio-41.es')).toBeVisible();
    await expect(page.getByText('dominio-01.es')).not.toBeVisible();

    await page.getByPlaceholder('Buscar dominio...').fill('dominio');
    await expect(page.getByText('dominio-01.es')).toBeVisible();
    await expect(page.getByText('dominio-41.es')).not.toBeVisible();
  });
});
