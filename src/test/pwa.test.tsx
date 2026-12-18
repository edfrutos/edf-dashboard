import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { OfflineBanner } from '@/components/pwa/OfflineBanner';
import { UpdatePrompt } from '@/components/pwa/UpdatePrompt';
import { reportApiNetworkError, reportApiResponse, resetConnectionState } from '@/lib/connection';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn() }) }));

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

const apiResponse = (headers: Record<string, string> = {}) => new Response('{}', { status: 200, headers });

afterEach(() => {
  act(() => resetConnectionState());
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('OfflineBanner', () => {
  it('solo aparece sin conexión y desaparece al recuperarla', () => {
    setOnline(true);
    render(<OfflineBanner />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => setOnline(false));
    expect(screen.getByRole('status')).toHaveTextContent('Sin conexión con el servidor: se muestran los últimos datos guardados');
    act(() => setOnline(true));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('con red pero datos de la caché del service worker avisa con su fecha, hasta que llega una respuesta de la red', () => {
    setOnline(true);
    render(<OfflineBanner />);
    act(() => reportApiResponse(apiResponse({ 'X-Served-From-Cache': '1', Date: 'Fri, 18 Dec 2026 11:30:00 GMT' })));
    expect(screen.getByRole('status')).toHaveTextContent(/datos guardados en este dispositivo \(del .*\d{2}:\d{2}\)/);
    act(() => reportApiResponse(apiResponse()));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('sin red ni datos guardados lo dice', () => {
    setOnline(true);
    render(<OfflineBanner />);
    act(() => reportApiNetworkError());
    expect(screen.getByRole('status')).toHaveTextContent('sin datos guardados en este dispositivo');
  });

  it('si unas peticiones tienen caché y otras no, manda el aviso de la caché con la fecha más antigua', () => {
    setOnline(true);
    render(<OfflineBanner />);
    act(() => {
      reportApiResponse(apiResponse({ 'X-Served-From-Cache': '1', Date: 'Fri, 18 Dec 2026 11:30:00 GMT' }));
      reportApiResponse(apiResponse({ 'X-Served-From-Cache': '1', Date: 'Thu, 17 Dec 2026 09:00:00 GMT' }));
      reportApiNetworkError();
    });
    expect(screen.getByRole('status')).toHaveTextContent(/datos guardados .*17 dic/);
  });
});

describe('UpdatePrompt', () => {
  type SWState = ReturnType<typeof useRegisterSW>;
  function mockSW({ needRefresh = false, offlineReady = false } = {}) {
    const state = {
      needRefresh: [needRefresh, vi.fn()],
      offlineReady: [offlineReady, vi.fn()],
      updateServiceWorker: vi.fn(async () => {}),
    } as unknown as SWState;
    vi.mocked(useRegisterSW).mockReturnValue(state);
    return state;
  }

  it('sin versión nueva no avisa', () => {
    mockSW();
    render(<UpdatePrompt />);
    expect(toast).not.toHaveBeenCalled();
  });

  it('con versión nueva ofrece actualizar, y al aceptar recarga con el service worker nuevo', () => {
    const sw = mockSW({ needRefresh: true });
    render(<UpdatePrompt />);
    expect(toast).toHaveBeenCalledWith('Hay una versión nueva del panel', expect.objectContaining({ duration: Infinity }));
    type Click = { onClick: (event?: unknown) => void };
    const options = vi.mocked(toast).mock.calls[0][1] as unknown as { action: Click; cancel: Click };
    options.action.onClick();
    expect(sw.updateServiceWorker).toHaveBeenCalledWith(true);
    options.cancel.onClick();
    expect(sw.needRefresh[1]).toHaveBeenCalledWith(false);
  });

  it('avisa una vez de que ya funciona sin conexión', () => {
    const sw = mockSW({ offlineReady: true });
    render(<UpdatePrompt />);
    expect(toast.success).toHaveBeenCalledWith('El panel ya funciona sin conexión', expect.any(Object));
    expect(sw.offlineReady[1]).toHaveBeenCalledWith(false);
  });

  it('busca versión nueva cada hora mientras hay conexión', () => {
    vi.useFakeTimers();
    mockSW();
    render(<UpdatePrompt />);
    const { onRegisteredSW } = vi.mocked(useRegisterSW).mock.calls[0][0]!;
    const registration = { update: vi.fn(async () => {}) } as unknown as ServiceWorkerRegistration;
    onRegisteredSW!('/sw.js', registration);
    setOnline(true);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(registration.update).toHaveBeenCalledTimes(1);
    setOnline(false);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(registration.update).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
