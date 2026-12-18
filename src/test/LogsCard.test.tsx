import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogsCard } from '@/components/dashboard/LogsCard';
import { useForceMockData, useLogSources, useLogTail } from '@/api/queries';
import type { LogSource, LogTail } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useForceMockData: vi.fn(), useLogSources: vi.fn(), useLogTail: vi.fn() }));

const NOW = Date.UTC(2026, 11, 18, 12);
const nginx: LogSource = { id: '1', name: 'nginx', path: '/var/log/nginx/error.log' };

const tail = (over: Partial<LogTail> = {}): LogTail =>
  ({
    ...nginx,
    available: true,
    size: 48213,
    modifiedAt: NOW - 3 * 60 * 1000,
    truncated: true,
    lines: [
      { text: '[error] open() failed', level: 'error' },
      { text: '[warn] upstream buffered', level: 'warning' },
      { text: '[notice] signal process started', level: 'info' },
    ],
    ...over,
  }) as LogTail;

function mockQueries({ sources = [nginx], data = tail(), sourcesError = false, forceMock = false } = {}) {
  vi.mocked(useForceMockData).mockReturnValue(forceMock);
  vi.mocked(useLogSources).mockReturnValue({
    data: { sources }, isLoading: false, isError: sourcesError,
  } as unknown as ReturnType<typeof useLogSources>);
  vi.mocked(useLogTail).mockReturnValue({
    data, isLoading: false, isError: false, dataUpdatedAt: NOW,
  } as unknown as ReturnType<typeof useLogTail>);
}

const items = () => within(screen.getByRole('list', { name: /Líneas del registro/ })).getAllByRole('listitem');

afterEach(() => vi.resetAllMocks());

describe('LogsCard', () => {
  it('muestra las líneas con su nivel y el resumen del fichero', () => {
    mockQueries();
    render(<LogsCard />);
    expect(useLogTail).toHaveBeenLastCalledWith('1', 200);
    expect(screen.getByText('Últimas 200 líneas de /var/log/nginx/error.log')).toBeInTheDocument();
    expect(screen.getByText(/^47,1 KB/)).toHaveTextContent('47,1 KB · modificado hace 3 min · 1 error, 1 aviso');
    expect(items().map((li) => li.dataset.level)).toEqual(['error', 'warning', 'info']);
  });

  it('filtra por nivel y por texto', async () => {
    mockQueries();
    render(<LogsCard />);
    await userEvent.click(screen.getByRole('tab', { name: 'Solo errores' }));
    expect(items()).toHaveLength(1);
    await userEvent.click(screen.getByRole('tab', { name: 'Todo' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en el registro' }), 'signal');
    expect(items()).toHaveLength(1);
    expect(items()[0]).toHaveTextContent('signal process started');
    await userEvent.click(screen.getByRole('tab', { name: 'Errores y avisos' }));
    expect(screen.getByText('Ninguna línea coincide con el filtro.')).toBeInTheDocument();
  });

  it('sin LOG_FILES explica cómo configurarlo', () => {
    mockQueries({ sources: [], data: undefined as unknown as LogTail });
    render(<LogsCard />);
    expect(screen.getByText(/No hay ficheros de log configurados/)).toBeInTheDocument();
    expect(screen.getByText(/LOG_FILES=nginx=/)).toBeInTheDocument();
  });

  it('sin permiso de lectura indica cómo darlo', () => {
    mockQueries({ data: { ...nginx, available: false, reason: 'permission', message: 'El usuario del panel no tiene permiso de lectura' } });
    render(<LogsCard />);
    expect(screen.getByText(/No se puede leer/)).toHaveTextContent('/var/log/nginx/error.log: el usuario del panel no tiene permiso de lectura.');
    expect(screen.getByText(/usermod -aG adm/)).toBeInTheDocument();
  });

  it('un fichero vacío se explica como recién rotado', () => {
    mockQueries({ data: tail({ lines: [], truncated: false }) });
    render(<LogsCard />);
    expect(screen.getByText(/El fichero está vacío/)).toBeInTheDocument();
  });

  it('si la API falla muestra datos de ejemplo rotulados y no pide el log real', () => {
    mockQueries({ sourcesError: true });
    render(<LogsCard />);
    expect(screen.getByText('Datos de ejemplo (API no disponible)')).toBeInTheDocument();
    expect(useLogTail).toHaveBeenLastCalledWith(null, 200);
    expect(items().length).toBeGreaterThan(0);
  });
});
