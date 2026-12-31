import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertsCard } from '@/components/dashboard/AlertsCard';
import type { AlertsStatus } from '@/types/domain';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base: AlertsStatus = {
  enabled: true,
  channels: [{ name: 'email', target: 'yo@example.com' }],
  settings: { diskPercent: 90, ramPercent: 95, sslDays: 14, remindHours: 24 },
  serverChecks: true,
  lastSslCheckAt: null,
  history: [],
  active: [],
};

function mockFetch(status: AlertsStatus, testResponse?: { status: number; body: unknown }) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/alerts/test')) {
      return new Response(JSON.stringify(testResponse?.body ?? {}), { status: testResponse?.status ?? 200 });
    }
    return new Response(JSON.stringify(status), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertsCard />
    </QueryClientProvider>,
  );
}

describe('AlertsCard', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('desactivados: explica qué variables configurar y no ofrece prueba', async () => {
    mockFetch({ ...base, enabled: false, channels: [] });
    renderCard();
    expect(await screen.findByText(/Desactivados/)).toBeInTheDocument();
    expect(screen.getByText('ALERT_EMAIL_TO')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar mensaje de prueba' })).not.toBeInTheDocument();
  });

  it('activos: muestra canales, qué vigila, avisos pendientes y los mensajes enviados', async () => {
    mockFetch({
      ...base,
      webChecks: true,
      lastWebCheck: { at: Date.now(), checked: 12 },
      active: [{ key: 'service:web', severity: 'critical', title: 'Servicio detenido: Web', detail: 'detenido', since: Date.now(), notified: false }],
      history: [{ at: Date.now(), kind: 'alert', lines: ['🔴 Servicio detenido: nginx — detenido'], results: [{ channel: 'email', ok: false, error: 'Connection refused' }], attempts: 3 }],
    });
    renderCard();
    expect(await screen.findByText('yo@example.com')).toBeInTheDocument();
    expect(screen.getByText(/disco ≥ 90 %, RAM ≥ 95 %/)).toBeInTheDocument();
    expect(screen.getByText(/Cada 5 min comprueba que las webs responden.*12 webs/)).toBeInTheDocument();
    expect(screen.getByText(/cada 24 h/)).toBeInTheDocument();
    expect(screen.getByText('Servicio detenido: Web')).toBeInTheDocument();
    expect(screen.getByText(/pendiente de confirmar o de enviar/)).toBeInTheDocument();
    expect(screen.getByText(/Correo: falló \(Connection refused\) · 3 intentos/)).toBeInTheDocument();
    expect(screen.getByText('🔴 Servicio detenido: nginx — detenido')).toBeInTheDocument();
  });

  it('historial: enseña los 5 últimos y despliega el resto', async () => {
    const history = Array.from({ length: 8 }, (_, i) => ({
      at: Date.now() - i * 60_000,
      kind: 'alert' as const,
      lines: [`aviso ${i + 1}`],
      results: [{ channel: 'email' as const, ok: true }],
      attempts: 1,
    }));
    mockFetch({ ...base, history });
    renderCard();
    expect(await screen.findByText('aviso 5')).toBeInTheDocument();
    expect(screen.queryByText('aviso 6')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver los 8' }));
    expect(screen.getByText('aviso 8')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver menos' }));
    expect(screen.queryByText('aviso 8')).not.toBeInTheDocument();
  });

  it('una respuesta guardada por una versión anterior, sin historial, no rompe la tarjeta', async () => {
    mockFetch({ ...base, history: undefined });
    renderCard();
    expect(await screen.findByText('Todavía no se ha enviado ninguno.')).toBeInTheDocument();
  });

  it('sin XML API avisa de que solo vigila los certificados', async () => {
    mockFetch({ ...base, serverChecks: false });
    renderCard();
    expect(await screen.findByText(/solo avisa de certificados SSL/)).toBeInTheDocument();
  });

  it('envía la prueba con la cabecera propia y muestra el resultado', async () => {
    const fetchMock = mockFetch(base, { status: 200, body: { results: [{ channel: 'email', ok: true }] } });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar mensaje de prueba' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Mensaje de prueba enviado', { description: 'Correo: enviado' }));
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/alerts/test'))!;
    expect(call[1]).toMatchObject({ method: 'POST', headers: { 'X-EDF-Request': '1' } });
  });

  it('un 429 se muestra como error con el motivo', async () => {
    mockFetch(base, { status: 429, body: { message: 'Espera 20 s antes de otra prueba' } });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar mensaje de prueba' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('No se pudo enviar la prueba', { description: 'Espera 20 s antes de otra prueba' }),
    );
  });
});
