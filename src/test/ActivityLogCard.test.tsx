import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActivityLogCard } from '@/components/dashboard/ActivityLogCard';
import { useForceMockData, useServerActivity } from '@/api/queries';
import type { ActionLogEvent, ServerActivity } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useServerActivity: vi.fn(), useForceMockData: vi.fn() }));

const MIN = 60 * 1000;
const NOW = Date.UTC(2026, 11, 18, 12);

const event = (over: Partial<ActionLogEvent>): ActionLogEvent => ({
  id: 1, type: 'updated', time: NOW - 5 * MIN, class: 'dns_zone', objectId: 'tienda.es', user: 'admin', host: '203.0.113.7', ...over,
});

type QueryResult = { data?: ServerActivity; isLoading?: boolean; isError?: boolean };
function mockQuery(result: QueryResult, forceMock = false) {
  vi.mocked(useForceMockData).mockReturnValue(forceMock);
  vi.mocked(useServerActivity).mockReturnValue({
    isLoading: false, isError: false, dataUpdatedAt: NOW, ...result,
  } as ReturnType<typeof useServerActivity>);
}

const bodyRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

afterEach(() => vi.resetAllMocks());

describe('ActivityLogCard', () => {
  it('lista las acciones con fecha relativa, acción, objeto, usuario e IP', () => {
    mockQuery({
      data: {
        available: true,
        events: [
          event({ id: 2 }),
          event({ id: 1, type: 'created', class: 'mailname', objectId: 'info@blog.net', user: '', host: '', time: NOW - 3 * 60 * MIN }),
        ],
      },
    });
    render(<ActivityLogCard />);
    expect(screen.getByText('Últimas acciones del Registro de acciones de Plesk (2)')).toBeInTheDocument();
    const [first, second] = bodyRows();
    expect(first).toHaveTextContent('hace 5 min');
    expect(first).toHaveTextContent('Modificación');
    expect(first).toHaveTextContent('Zona DNS');
    expect(first).toHaveTextContent('tienda.es');
    expect(first).toHaveTextContent('admin');
    expect(first).toHaveTextContent('203.0.113.7');
    expect(second).toHaveTextContent('hace 3 h');
    expect(second).toHaveTextContent('Creación');
    expect(second).toHaveTextContent('Buzón de correo');
    // Sin usuario es una acción del sistema
    expect(second).toHaveTextContent('Sistema');
  });

  it('filtra por texto y avisa si nada coincide', async () => {
    mockQuery({ data: { available: true, events: [event({ id: 2 }), event({ id: 1, objectId: 'blog.net', user: 'cliente' })] } });
    render(<ActivityLogCard />);
    const input = screen.getByRole('searchbox', { name: 'Filtrar actividad' });
    await userEvent.type(input, 'cliente');
    expect(bodyRows()).toHaveLength(1);
    expect(bodyRows()[0]).toHaveTextContent('blog.net');
    await userEvent.clear(input);
    await userEvent.type(input, 'nada');
    expect(screen.getByText('Ninguna acción coincide con «nada».')).toBeInTheDocument();
  });

  it('sin credenciales de la XML API explica qué falta', () => {
    mockQuery({ data: { available: false, events: [] } });
    render(<ActivityLogCard />);
    expect(screen.getByText(/el servidor necesita/)).toHaveTextContent('PLESK_USER');
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('con el registro vacío lo dice', () => {
    mockQuery({ data: { available: true, events: [] } });
    render(<ActivityLogCard />);
    expect(screen.getByText('Plesk no tiene acciones registradas.')).toBeInTheDocument();
  });

  it('si la API falla muestra datos de ejemplo rotulados', () => {
    mockQuery({ isError: true });
    render(<ActivityLogCard />);
    expect(screen.getByText('Datos de ejemplo (API no disponible)')).toBeInTheDocument();
    expect(bodyRows().length).toBeGreaterThan(0);
  });

  it('mientras carga muestra el indicador', () => {
    mockQuery({ isLoading: true });
    render(<ActivityLogCard />);
    expect(screen.getByLabelText('Cargando actividad')).toBeInTheDocument();
  });
});
