import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Header } from '@/components/layout/Header';

// La campana tiene sus propios tests
vi.mock('@/components/layout/NotificationsMenu', () => ({ NotificationsMenu: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function Location() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="location">{pathname + search}</output>
      {/* Simulan la navegación desde fuera del encabezado (enlaces, atrás/adelante) */}
      <button type="button" onClick={() => navigate('/ssl?q=beta')}>ir-ssl</button>
      <button type="button" onClick={() => navigate('/')}>ir-inicio</button>
    </>
  );
}

let queryClient: QueryClient;
function renderHeader(url = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <Header />
        <Routes>
          <Route path="*" element={<Location />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const location = () => screen.getByTestId('location');
const searchBox = () => screen.getByRole('searchbox', { name: 'Buscar dominios' });

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('Header', () => {
  it('la búsqueda lleva a /dominios con ?q= (sin espacios ni q si está vacía)', async () => {
    const user = userEvent.setup();
    renderHeader();
    await user.type(searchBox(), '  mi tienda.es {Enter}');
    expect(location()).toHaveTextContent('/dominios?q=mi%20tienda.es');

    await user.clear(searchBox());
    await user.type(searchBox(), '{Enter}');
    expect(location()).toHaveTextContent(/^\/dominios$/);
  });

  it('el campo refleja ?q= de la URL y se sincroniza al navegar', async () => {
    const user = userEvent.setup();
    renderHeader('/dominios?q=alfa');
    expect(searchBox()).toHaveValue('alfa');
    await user.click(screen.getByRole('button', { name: 'ir-ssl' }));
    expect(searchBox()).toHaveValue('beta');
    await user.click(screen.getByRole('button', { name: 'ir-inicio' }));
    expect(searchBox()).toHaveValue('');
  });

  it('actualizar recarga las consultas activas y avisa al terminar', async () => {
    let finish!: () => void;
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(() => new Promise<void>((r) => { finish = r; }));
    const user = userEvent.setup();
    renderHeader();

    const button = screen.getByTitle('Actualizar datos');
    await user.click(button);
    expect(invalidate).toHaveBeenCalledWith({ refetchType: 'active' }, { throwOnError: true });
    // Mientras recarga, el botón queda bloqueado para no lanzar recargas en paralelo
    expect(screen.getByTitle('Actualizando…')).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await act(async () => finish());
    expect(toast.success).toHaveBeenCalledWith('Datos actualizados');
    expect(screen.getByTitle('Actualizar datos')).toBeEnabled();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('si la recarga falla muestra el error y vuelve a habilitar el botón', async () => {
    vi.spyOn(queryClient, 'invalidateQueries').mockRejectedValue(new Error('Plesk no responde'));
    const user = userEvent.setup();
    renderHeader();
    await user.click(screen.getByTitle('Actualizar datos'));
    expect(toast.error).toHaveBeenCalledWith('No se pudieron actualizar los datos', { description: 'Plesk no responde' });
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByTitle('Actualizar datos')).toBeEnabled();
  });

  it('el menú de cuenta navega a perfil y configuración, y cierra sesión', async () => {
    const user = userEvent.setup();
    renderHeader('/servidor');
    // Botones del encabezado: actualizar y cuenta (la campana está simulada)
    const account = () => screen.getByRole('banner').querySelectorAll('button')[1];

    await user.click(account());
    await user.click(await screen.findByRole('menuitem', { name: 'Perfil' }));
    expect(location()).toHaveTextContent('/perfil');

    await user.click(account());
    await user.click(await screen.findByRole('menuitem', { name: 'Configuración' }));
    expect(location()).toHaveTextContent('/configuracion');

    await user.click(account());
    await user.click(await screen.findByRole('menuitem', { name: 'Cerrar sesión' }));
    expect(toast.success).toHaveBeenCalledWith('Sesión cerrada');
    expect(location()).toHaveTextContent(/^\/$/);
  });
});
