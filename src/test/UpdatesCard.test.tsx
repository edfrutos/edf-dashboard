import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UpdatesCard } from '@/components/dashboard/UpdatesCard';
import type { WordPressSite, WordPressStatus, WordPressUpdate } from '@/types/domain';

const update = (name: string, version: string, updateVersion: string, extra: Partial<WordPressUpdate> = {}): WordPressUpdate => ({
  type: 'plugin',
  slug: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  version,
  updateVersion,
  status: 'active',
  available: true,
  ...extra,
});

const site = (id: number, host: string, updates?: WordPressUpdate[], extra: Partial<WordPressSite> = {}): WordPressSite => ({
  id,
  url: `https://${host}`,
  host,
  name: host,
  version: '7.2',
  ok: true,
  checked: 10,
  items: [],
  updates,
  ...extra,
});

const status = (sites: WordPressSite[] | null, extra: Partial<WordPressStatus> = {}): WordPressStatus => ({
  configured: true,
  scanning: false,
  lastScanAt: Date.now() - 3600_000,
  nextScanAt: Date.now() + 3600_000,
  error: null,
  sites,
  ...extra,
});

function renderCard(body: WordPressStatus) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <UpdatesCard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('UpdatesCard', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('resume y lista lo pendiente por web, primero la que más tiene en lo activo', async () => {
    renderCard(
      status([
        site(1, 'poco.es', [update('Astra', '4.0', '4.1', { type: 'theme', status: 'inactive' })]),
        site(2, 'mucho.es', [
          update('WP Rocket', '3.21.2', '3.24.4'),
          update('ARMember', '7.8', '8.0', { available: false }),
        ]),
        site(3, 'aldia.es', []),
        site(4, 'roto.es', undefined, { ok: false, error: 'sin base de datos' }),
      ]),
    );
    expect(await screen.findByText('2 actualizaciones en 2 webs (1 en plugins o temas activos), y 1 que exige un PHP o un WordPress más recientes.')).toBeInTheDocument();
    const sections = screen.getAllByRole('region');
    expect(sections.map((s) => s.getAttribute('aria-label'))).toEqual(['mucho.es', 'poco.es']);
    expect(screen.getByText('WP Rocket')).toBeInTheDocument();
    expect(screen.getByText('· exige un PHP o un WordPress más recientes')).toBeInTheDocument();
    expect(screen.getByText(/Tema · desactivado/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Servidor/ })).toHaveAttribute('href', '/servidor');
  });

  it('dice que todo está al día si no queda nada', async () => {
    renderCard(status([site(1, 'a.es', []), site(2, 'b.es', [])]));
    expect(await screen.findByText('Todo al día en 2 webs.')).toBeInTheDocument();
  });

  it('con una revisión de antes de esta función, espera a la siguiente', async () => {
    renderCard(status([site(1, 'a.es')]));
    expect(await screen.findByText(/Aún no hay datos/)).toBeInTheDocument();
  });

  it('sin clave de Wordfence explica de qué depende', async () => {
    renderCard(status(null, { configured: false, lastScanAt: null, nextScanAt: null }));
    expect(await screen.findByText('WORDFENCE_API_KEY')).toBeInTheDocument();
  });

  it('enseña 4 por web y el resto al desplegar', async () => {
    renderCard(status([site(1, 'a.es', ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis'].map((n) => update(n, '1', '2')))]));
    expect(await screen.findByText('Uno')).toBeInTheDocument();
    expect(screen.queryByText('Cinco')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver 2 más' }));
    expect(screen.getByText('Seis')).toBeInTheDocument();
  });
});
