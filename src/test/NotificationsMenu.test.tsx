import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { NotificationsMenu } from '@/components/layout/NotificationsMenu';
import { useDomains, useForceMockData, useServerStats } from '@/api/queries';
import type { Domain, ServerService } from '@/types/domain';

vi.mock('@/api/queries', () => ({
  useDomains: vi.fn(),
  useServerStats: vi.fn(),
  useForceMockData: vi.fn(),
}));

function domain(id: string, name: string, extra: Partial<Domain> = {}): Domain {
  return {
    id, name, ip: '192.0.2.1', status: 'active', sslStatus: 'valid', sslExpiry: '2099-01-01',
    domainExpiry: '', diskUsage: 0, diskQuota: 0, bandwidth: 0, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

type QueryResult = { data?: unknown; isError?: boolean };
function mockQueries({ domains = {}, server = {}, forceMock = false }: { domains?: QueryResult; server?: QueryResult; forceMock?: boolean }) {
  vi.mocked(useForceMockData).mockReturnValue(forceMock);
  vi.mocked(useDomains).mockReturnValue({ isError: false, ...domains } as ReturnType<typeof useDomains>);
  vi.mocked(useServerStats).mockReturnValue({ isError: false, ...server } as ReturnType<typeof useServerStats>);
}

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

function renderMenu() {
  return render(
    <MemoryRouter>
      <NotificationsMenu />
      <Routes>
        <Route path="*" element={<Location />} />
      </Routes>
    </MemoryRouter>,
  );
}

const stopped: ServerService[] = [{ id: 'smtp', title: 'Postfix', state: 'stopped' }];

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 8, 12) }));
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('NotificationsMenu', () => {
  it('sin avisos no muestra contador', async () => {
    mockQueries({ domains: { data: [domain('1', 'ok.es')] }, server: { data: { services: [] } } });
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
    expect(screen.getByText('No hay notificaciones nuevas')).toBeInTheDocument();
  });

  it('contador rojo con avisos críticos, ámbar si solo hay advertencias', () => {
    mockQueries({ domains: { data: [domain('1', 'a.es', { sslStatus: 'expiring', sslExpiry: '2026-12-20' })] } });
    const { unmount } = renderMenu();
    const badge = () => screen.getByRole('button', { name: /^Notificaciones: / }).querySelector('span')!;
    expect(screen.getByRole('button', { name: 'Notificaciones: 1 aviso' })).toBeInTheDocument();
    expect(badge()).toHaveClass('bg-warning');
    unmount();

    mockQueries({ domains: { data: [domain('1', 'a.es', { sslStatus: 'expiring', sslExpiry: '2026-12-20' })] }, server: { data: { services: stopped } } });
    renderMenu();
    expect(screen.getByRole('button', { name: 'Notificaciones: 2 avisos' })).toBeInTheDocument();
    expect(badge()).toHaveClass('bg-destructive');
  });

  it('lista los avisos y navega al detalle', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mockQueries({
      domains: { data: [domain('1', 'tienda.es', { sslStatus: 'expiring', sslExpiry: '2026-12-20' })] },
      server: { data: { services: stopped } },
    });
    renderMenu();
    await user.click(screen.getByRole('button', { name: /Notificaciones: 2/ }));
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toHaveTextContent('PostfixServicio detenido');
    expect(items[1]).toHaveTextContent('tienda.esEl certificado vence en 12 días');
    await user.click(items[1]);
    expect(screen.getByTestId('location')).toHaveTextContent('/ssl?q=tienda.es');
  });

  it('muestra 8 avisos como máximo y cuántos quedan', async () => {
    const many = Array.from({ length: 11 }, (_, i) => domain(String(i), `d${i}.es`, { sslStatus: 'expired', sslExpiry: '2026-11-01' }));
    mockQueries({ domains: { data: many } });
    renderMenu();
    const bell = screen.getByRole('button', { name: 'Notificaciones: 11 avisos' });
    expect(bell).toHaveTextContent('9+');
    await userEvent.click(bell);
    expect(screen.getAllByRole('menuitem')).toHaveLength(8);
    expect(screen.getByText('y 3 avisos más')).toBeInTheDocument();
  });

  it('si falla una API lo indica y no avisa a partir de datos de ejemplo', async () => {
    mockQueries({ domains: { isError: true }, server: { isError: true } });
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
    expect(
      screen.getByText('No se pudo comprobar el estado de los dominios y certificados ni de los servicios del servidor.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No hay notificaciones nuevas')).not.toBeInTheDocument();
  });

  it('en modo demo usa los datos de ejemplo', () => {
    mockQueries({ forceMock: true });
    renderMenu();
    // mockData.ts: un certificado por vencer y uno vencido (fail2ban está detenido a propósito)
    expect(screen.getByRole('button', { name: /^Notificaciones: \d+ avisos?$/ })).toBeInTheDocument();
  });
});
