import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { WordPressCard } from '@/components/dashboard/WordPressCard';
import type { WordPressStatus } from '@/types/domain';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base: WordPressStatus = {
  configured: true,
  scanning: false,
  lastScanAt: Date.now() - 3600_000,
  nextScanAt: Date.now() + 3600_000,
  error: null,
  sites: [
    {
      id: 9,
      url: 'https://web.es',
      host: 'web.es',
      name: 'Web',
      version: '7.2',
      ok: true,
      checked: 20,
      items: [
        {
          type: 'plugin',
          slug: 'armember',
          name: 'ARMember',
          version: '7.8',
          status: 'active',
          fixedIn: '7.9.1',
          unpatched: false,
          vulns: [{ id: 'a', title: 'SQL Injection', rating: 'High', score: 8.1, cve: 'CVE-2026-42417', link: 'https://www.wordfence.com/x', published: null }],
        },
      ],
    },
  ],
};

function mockFetch(status: WordPressStatus, scan?: { status: number; body: unknown }) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
    if (url.endsWith('/wordpress/scan')) return new Response(JSON.stringify(scan?.body ?? {}), { status: scan?.status ?? 202 });
    return new Response(JSON.stringify(status), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WordPressCard />
    </QueryClientProvider>,
  );
}

describe('WordPressCard', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('sin clave explica cómo activarlo', async () => {
    mockFetch({ ...base, configured: false, sites: null, lastScanAt: null, nextScanAt: null });
    renderCard();
    expect(await screen.findByText('WORDFENCE_API_KEY')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comprobar ahora' })).not.toBeInTheDocument();
  });

  it('muestra lo vulnerable y comprueba con la cabecera anti-CSRF', async () => {
    const fetchMock = mockFetch(base, { status: 202, body: { started: true, status: { ...base, scanning: true } } });
    renderCard();
    expect(await screen.findByText('ARMember 7.8')).toBeInTheDocument();
    expect(screen.getByText('Actualiza a 7.9.1 o posterior')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /SQL Injection/ })).toHaveAttribute('href', 'https://www.wordfence.com/x');
    await userEvent.click(screen.getByRole('button', { name: 'Comprobar ahora' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/wordpress/scan'))!;
    expect((init as RequestInit).method).toBe('POST');
    expect((init as RequestInit).headers).toMatchObject({ 'X-EDF-Request': '1' });
  });

  it('si la comprobación se rechaza, lo cuenta', async () => {
    mockFetch(base, { status: 429, body: { message: 'Espera 30 s antes de otra comprobación' } });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Comprobar ahora' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo comprobar', { description: 'Espera 30 s antes de otra comprobación' }));
  });

  it('con datos de ejemplo no consulta nada', () => {
    sessionStorage.setItem('useMockData', 'true');
    const fetchMock = mockFetch(base);
    renderCard();
    expect(screen.getByText('No disponible con datos de ejemplo.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
