import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MetricsHistoryCard } from '@/components/dashboard/MetricsHistoryCard';
import { useForceMockData, useServerHistory } from '@/api/queries';
import type { MetricsHistory, MetricsSample } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useServerHistory: vi.fn(), useForceMockData: vi.fn() }));

const MIN = 60 * 1000;
const NOW = Date.UTC(2026, 11, 17, 12);

function history(samples: MetricsSample[], extra: Partial<MetricsHistory> = {}): MetricsHistory {
  return { range: '24h', intervalMs: 5 * MIN, sampling: true, samples, ...extra };
}

type QueryResult = { data?: MetricsHistory; isLoading?: boolean; isError?: boolean };
function mockQuery(result: QueryResult, forceMock = false) {
  vi.mocked(useForceMockData).mockReturnValue(forceMock);
  vi.mocked(useServerHistory).mockReturnValue({
    isLoading: false, isError: false, dataUpdatedAt: NOW, ...result,
  } as ReturnType<typeof useServerHistory>);
}

const summaryOf = (label: string) => screen.getByRole('region', { name: `Histórico de ${label}` }).querySelector('p')!;

afterEach(() => vi.resetAllMocks());

describe('MetricsHistoryCard', () => {
  it('resume cada métrica y ofrece los datos en una tabla', async () => {
    mockQuery({
      data: history([
        { t: NOW - 10 * MIN, cpu: 10, ram: 40, disk: 30 },
        { t: NOW - 5 * MIN, cpu: 30, ram: 42, disk: null },
        { t: NOW, cpu: 20, ram: 44, disk: 31 },
      ]),
    });
    render(<MetricsHistoryCard />);
    expect(screen.getByText('Uso en %, una muestra cada 5 min')).toBeInTheDocument();
    expect(summaryOf('CPU')).toHaveTextContent('Actual 20 % · Media 20 % · Máx 30 %');
    expect(summaryOf('RAM')).toHaveTextContent('Actual 44 % · Media 42 % · Máx 44 %');
    expect(summaryOf('Disco')).toHaveTextContent('Actual 31 % · Media 30,5 % · Máx 31 %');

    await userEvent.click(screen.getByText('Ver los datos en una tabla'));
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(4); // cabecera + 3 muestras, la más reciente primero
    expect(rows[1]).toHaveTextContent('20 %');
    expect(rows[2]).toHaveTextContent('N/D');
  });

  it('cambiar a 7 días pide ese rango y avisa de la agregación', async () => {
    mockQuery({ data: history([]) });
    render(<MetricsHistoryCard />);
    expect(useServerHistory).toHaveBeenLastCalledWith('24h');
    await userEvent.click(screen.getByRole('tab', { name: '7 días' }));
    expect(useServerHistory).toHaveBeenLastCalledWith('7d');
    expect(screen.getByText('Uso en %, una muestra cada 5 min (media de cada media hora)')).toBeInTheDocument();
  });

  it('sin credenciales de la XML API explica por qué no hay histórico', () => {
    mockQuery({ data: history([], { sampling: false }) });
    render(<MetricsHistoryCard />);
    expect(screen.getByText(/Sin histórico: el servidor necesita/)).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('con menos de dos muestras indica que está recopilando datos', () => {
    mockQuery({ data: history([{ t: NOW, cpu: 1, ram: 1, disk: 1 }]) });
    render(<MetricsHistoryCard />);
    expect(screen.getByText(/Recopilando datos: se guarda una muestra cada 5 min/)).toBeInTheDocument();
  });

  it('mientras carga muestra un indicador', () => {
    mockQuery({ isLoading: true });
    render(<MetricsHistoryCard />);
    expect(screen.getByLabelText('Cargando histórico')).toBeInTheDocument();
  });

  it('si la API falla, o en modo demo, muestra datos de ejemplo rotulados', () => {
    mockQuery({ isError: true });
    const { unmount } = render(<MetricsHistoryCard />);
    expect(screen.getByText('Datos de ejemplo (API no disponible)')).toBeInTheDocument();
    expect(screen.getAllByRole('region')).toHaveLength(3);
    unmount();

    mockQuery({}, true);
    render(<MetricsHistoryCard />);
    expect(screen.getByText('Datos de ejemplo (API no disponible)')).toBeInTheDocument();
  });
});
