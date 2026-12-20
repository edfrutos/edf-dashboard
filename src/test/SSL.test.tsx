import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import SSL from '@/pages/SSL';
import { useConfig, useDomains, useForceMockData } from '@/api/queries';
import { mockDomains } from '@/data/mockData';
import type { Domain } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useDomains: vi.fn(), useForceMockData: vi.fn(), useConfig: vi.fn() }));
vi.mock('@/components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));

function domain(id: string, name: string, extra: Partial<Domain> = {}): Domain {
  return {
    id, name, ip: '192.0.2.1', status: 'active', sslStatus: 'valid', sslExpiry: '2027-06-01',
    domainExpiry: '', diskUsage: 0, diskQuota: 0, bandwidth: 0, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

const domains = [
  domain('1', 'valido.es'),
  domain('2', 'pronto.es', { sslStatus: 'expiring', sslExpiry: '2026-12-20' }),
  domain('3', 'caducado.es', { sslStatus: 'expired', sslExpiry: '2026-11-01' }),
  domain('4', 'raro.es', { sslStatus: 'untrusted', sslExpiry: '2027-02-01', sslError: 'self-signed certificate' }),
  domain('5', 'sin.es', { sslStatus: 'none', sslExpiry: '' }),
  domain('6', 'fallo.es', { sslStatus: 'unknown', sslExpiry: '', sslError: 'ETIMEDOUT' }),
];

type QueryResult = { data?: unknown; isLoading?: boolean; isError?: boolean; error?: Error | null };
function mockQueries(result: QueryResult = { data: domains }, forceMock = false) {
  vi.mocked(useForceMockData).mockReturnValue(forceMock);
  vi.mocked(useDomains).mockReturnValue({ isLoading: false, isError: false, error: null, ...result } as ReturnType<typeof useDomains>);
}
function mockConfig(pleskPanelBase: string | null) {
  vi.mocked(useConfig).mockReturnValue({ data: { pleskPanelBase, sshHost: null } } as ReturnType<typeof useConfig>);
}

function renderPage(url = '/ssl') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <SSL />
    </MemoryRouter>,
  );
}

const cardNames = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
/** Recuadro de resumen: el contenedor clicable con la etiqueta y el contador */
const statCard = (label: string) => screen.getAllByText(label).find((el) => el.tagName === 'SPAN')!.closest('div.rounded-lg') as HTMLElement;

let openSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 8, 12) });
  mockConfig('https://plesk.test:8443');
  mockQueries();
  openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('Página SSL', () => {
  it('resume los certificados por estado', () => {
    renderPage();
    expect(screen.getByText('Datos en vivo desde Plesk')).toBeInTheDocument();
    expect(within(statCard('Certificados válidos')).getByText('1')).toBeInTheDocument();
    expect(within(statCard('Por vencer')).getByText('1')).toBeInTheDocument();
    expect(within(statCard('Vencidos')).getByText('1')).toBeInTheDocument();
    expect(within(statCard('No confiables')).getByText('1')).toBeInTheDocument();
    expect(within(statCard('Sin certificado')).getByText('1')).toBeInTheDocument();
    expect(screen.getByText('6 dominios')).toBeInTheDocument();
  });

  it('si la API falla usa los datos de ejemplo y lo indica', () => {
    mockQueries({ isError: true, error: new Error('401') });
    renderPage();
    expect(screen.getByText('Usando datos de ejemplo (API no disponible)')).toHaveAttribute('title', '401');
    expect(screen.getByText(`${mockDomains.length} dominios`)).toBeInTheDocument();
  });

  it('un recuadro del resumen filtra y, pulsado otra vez, quita el filtro', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(statCard('Vencidos'));
    expect(cardNames()).toEqual(['caducado.es']);
    expect(screen.getByText('1 de 6 dominios')).toBeInTheDocument();
    await user.click(statCard('Vencidos'));
    expect(cardNames()).toHaveLength(6);
  });

  it('las píldoras filtran por estado del certificado', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Comprobación fallida' }));
    expect(cardNames()).toEqual(['fallo.es']);
    await user.click(screen.getByRole('button', { name: 'No confiables' }));
    expect(cardNames()).toEqual(['raro.es']);
    await user.click(screen.getByRole('button', { name: 'Todos' }));
    expect(cardNames()).toHaveLength(6);
  });

  it('llega filtrada con ?q= (desde la campana) y combina búsqueda y filtro', async () => {
    const user = userEvent.setup();
    renderPage('/ssl?q=pronto');
    expect(screen.getByRole('searchbox')).toHaveValue('pronto');
    expect(cardNames()).toEqual(['pronto.es']);

    await user.click(screen.getByRole('button', { name: 'Vencidos' }));
    expect(screen.getByText('No hay dominios que coincidan con los filtros.')).toBeInTheDocument();
  });

  it('la tabla muestra los días restantes y el motivo de los errores', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Tabla' }));
    const row = (name: string) => screen.getByText(name).closest('tr')!;

    expect(within(row('valido.es')).getByText(/^\d+ días$/)).toHaveClass('text-muted-foreground');
    expect(within(row('pronto.es')).getByText('12 días')).toHaveClass('text-warning');
    expect(within(row('caducado.es')).getByText('Vencido')).toHaveClass('text-destructive');
    expect(within(row('sin.es')).getByText('—')).toBeInTheDocument();
    expect(within(row('fallo.es')).getByText('—')).toBeInTheDocument();

    expect(within(row('raro.es')).getByTitle('Error de validación TLS: self-signed certificate')).toBeInTheDocument();
    expect(within(row('fallo.es')).getByTitle('No se pudo comprobar el certificado: ETIMEDOUT')).toBeInTheDocument();
  });

  it('ofrece renovar solo los certificados con problemas y abre Plesk', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Tabla' }));
    const renew = (name: string) => within(screen.getByText(name).closest('tr')!).queryByRole('button', { name: 'Renovar SSL' });

    expect(renew('valido.es')).toBeNull();
    expect(renew('fallo.es')).toBeNull();
    for (const name of ['pronto.es', 'caducado.es', 'raro.es', 'sin.es']) expect(renew(name)).toBeEnabled();

    await user.click(renew('caducado.es')!);
    expect(openSpy).toHaveBeenLastCalledWith('https://plesk.test:8443/modules/sslit/index.php/index/certificate/id/3', '_blank', 'noopener,noreferrer');
  });

  it('sin PLESK_URL el botón de renovar está desactivado y lo explica', async () => {
    mockConfig(null);
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Tabla' }));
    const button = within(screen.getByText('pronto.es').closest('tr')!).getByRole('button', { name: 'Renovar SSL' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Configura PLESK_PUBLIC_URL en el servidor');
  });
});
