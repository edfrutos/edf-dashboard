import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { toast } from 'sonner';
import Dominios from '@/pages/Dominios';
import { useConfig, useDomains, useForceMockData } from '@/api/queries';
import { downloadCsv } from '@/lib/csv';
import { mockDomains } from '@/data/mockData';
import type { Domain } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useDomains: vi.fn(), useForceMockData: vi.fn(), useConfig: vi.fn() }));
// El layout (barra lateral, encabezado, campana) tiene sus propios tests
vi.mock('@/components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/lib/csv', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/csv')>()), downloadCsv: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function domain(id: string, name: string, extra: Partial<Domain> = {}): Domain {
  return {
    id, name, ip: '192.0.2.1', status: 'active', sslStatus: 'valid', sslExpiry: '2027-01-01',
    domainExpiry: '2027-06-01', diskUsage: 1024, diskQuota: 10240, bandwidth: 2, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

const domains = [
  domain('1', 'beta.es'),
  domain('2', 'alfa.es', { status: 'inactive' }),
  domain('3', 'blog.alfa.es', { isSubdomain: true, sslStatus: 'expiring' }),
];

type QueryResult = { data?: unknown; isLoading?: boolean; isError?: boolean; error?: Error | null };
function mockQueries(result: QueryResult = { data: domains }, forceMock = false) {
  vi.mocked(useForceMockData).mockReturnValue(forceMock);
  vi.mocked(useDomains).mockReturnValue({ isLoading: false, isError: false, error: null, ...result } as ReturnType<typeof useDomains>);
}

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

function renderPage(url = '/dominios') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/dominios" element={<><Dominios /><Location /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

const cardNames = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

beforeEach(() => {
  vi.mocked(useConfig).mockReturnValue({ data: { pleskPanelBase: 'https://plesk.test:8443', sshHost: null } } as ReturnType<typeof useConfig>);
  mockQueries();
});
afterEach(() => vi.resetAllMocks());

describe('Página Dominios', () => {
  it('muestra los dominios en vivo ordenados por nombre, sin duplicados ni entradas inválidas', () => {
    mockQueries({ data: [...domains, domain('1', 'duplicado.es'), domain('', 'sin-id.es'), null] });
    renderPage();
    expect(screen.getByText('Datos en vivo desde Plesk')).toBeInTheDocument();
    expect(cardNames()).toEqual(['alfa.es', 'beta.es', 'blog.alfa.es']);
    expect(screen.getByText('3 dominios')).toBeInTheDocument();
  });

  it('si la API falla usa los datos de ejemplo y lo indica', () => {
    mockQueries({ isError: true, error: new Error('ECONNREFUSED') });
    renderPage();
    expect(screen.getByText('Usando datos de ejemplo (API no disponible)')).toHaveAttribute('title', 'ECONNREFUSED');
    expect(screen.getByText(`${mockDomains.length} dominios`)).toBeInTheDocument();
  });

  it('mientras carga no muestra tarjetas ni deja exportar', () => {
    mockQueries({ isLoading: true });
    renderPage();
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
  });

  it('filtra con ?q= de la URL y la búsqueda actualiza la URL', async () => {
    const user = userEvent.setup();
    renderPage('/dominios?q=alfa');
    expect(screen.getByRole('searchbox', { name: 'Buscar dominio' })).toHaveValue('alfa');
    expect(cardNames()).toEqual(['alfa.es', 'blog.alfa.es']);
    expect(screen.getByText('2 de 3 dominios')).toBeInTheDocument();

    const search = screen.getByRole('searchbox', { name: 'Buscar dominio' });
    await user.clear(search);
    await user.type(search, 'beta');
    expect(screen.getByTestId('location')).toHaveTextContent('/dominios?q=beta');
    expect(cardNames()).toEqual(['beta.es']);

    await user.clear(search);
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/dominios$/);
    await user.type(search, 'nada');
    expect(screen.getByText('No hay dominios que coincidan con la búsqueda o filtros.')).toBeInTheDocument();
  });

  it('filtra por estado, por SSL y por tipo', async () => {
    const user = userEvent.setup();
    renderPage();
    const [estado, ssl, tipo] = screen.getAllByRole('combobox');

    await user.click(estado);
    await user.click(await screen.findByRole('option', { name: 'Inactivo' }));
    expect(cardNames()).toEqual(['alfa.es']);
    expect(screen.getByText('1 de 3 dominios')).toBeInTheDocument();

    await user.click(estado);
    await user.click(await screen.findByRole('option', { name: 'Todos los estados' }));
    await user.click(ssl);
    await user.click(await screen.findByRole('option', { name: 'Próximo a vencer' }));
    expect(cardNames()).toEqual(['blog.alfa.es']);

    await user.click(ssl);
    await user.click(await screen.findByRole('option', { name: 'Todos los SSL' }));
    await user.click(tipo);
    await user.click(await screen.findByRole('option', { name: 'Solo principales' }));
    expect(cardNames()).toEqual(['alfa.es', 'beta.es']);
  });

  it('pagina de 20 en 20 y vuelve a la primera página al buscar', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 25 }, (_, i) => domain(String(i), `d${String(i).padStart(2, '0')}.es`));
    mockQueries({ data: many });
    renderPage();
    expect(screen.getByText('Mostrando 1-20 de 25 dominios')).toBeInTheDocument();
    expect(cardNames()).toHaveLength(20);

    await user.click(screen.getByRole('link', { name: /siguiente|next/i }));
    expect(screen.getByText('Mostrando 21-25 de 25 dominios')).toBeInTheDocument();
    expect(cardNames()).toEqual(['d20.es', 'd21.es', 'd22.es', 'd23.es', 'd24.es']);

    await user.type(screen.getByRole('searchbox', { name: 'Buscar dominio' }), 'd1');
    expect(cardNames()[0]).toBe('d10.es');
    expect(screen.getByText('10 de 25 dominios')).toBeInTheDocument();
  });

  it('la vista de tabla ordena desde las cabeceras', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Tabla' }));
    const rowNames = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].querySelector('p')!.textContent);
    expect(rowNames()).toEqual(['alfa.es', 'beta.es', 'blog.alfa.es']);
    await user.click(screen.getByText('Dominio'));
    expect(rowNames()).toEqual(['blog.alfa.es', 'beta.es', 'alfa.es']);
  });

  it('exporta a CSV lo filtrado (todas las páginas) y avisa si son datos de ejemplo', async () => {
    const user = userEvent.setup();
    const { unmount } = renderPage('/dominios?q=alfa');
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [filename, csv] = vi.mocked(downloadCsv).mock.calls[0];
    expect(filename).toMatch(/^dominios-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csv).toContain('alfa.es');
    expect(csv).not.toContain('beta.es');
    expect(toast.success).toHaveBeenCalledWith('2 dominios exportados a CSV', { description: undefined });
    unmount();

    mockQueries({}, true);
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(vi.mocked(downloadCsv).mock.calls[1][0]).toMatch(/^dominios-ejemplo-/);
    expect(toast.success).toHaveBeenLastCalledWith(expect.any(String), {
      description: 'Son datos de ejemplo: la API de Plesk no está disponible.',
    });
  });
});
