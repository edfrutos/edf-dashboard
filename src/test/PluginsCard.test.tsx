import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PluginsCard } from '@/components/dashboard/PluginsCard';
import type { PluginJob, PluginsStatus, PluginSearchResult, PluginUpload } from '@/types/domain';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const status: PluginsStatus = {
  inventoryAt: Date.now() - 3600_000,
  refreshing: false,
  refreshError: null,
  sites: 3,
  uploadProblem: null,
  maxZipBytes: 100 * 1024 * 1024,
  job: null,
};

const found: PluginSearchResult = {
  results: [
    {
      type: 'plugin',
      slug: 'wp-rocket',
      title: 'WP Rocket',
      sites: [
        { id: 1, host: 'efjdev.com', url: 'https://efjdev.com', version: '3.21.2', status: 'inactive' },
        { id: 9, host: 'edefrutos2023.xyz', url: 'https://edefrutos2023.xyz', version: '3.21.2', status: 'active-network' },
      ],
    },
  ],
  failed: ['roto.es'],
};

const job: PluginJob = {
  id: 'j',
  type: 'plugin',
  slug: 'wp-rocket',
  zipName: 'wp-rocket.zip',
  activate: 'all',
  startedAt: Date.now(),
  finishedAt: null,
  sites: [{ id: 9, host: 'edefrutos2023.xyz', url: 'https://edefrutos2023.xyz', state: 'running', before: '3.21.2', statusBefore: 'active-network', after: null, statusAfter: null, http: null, message: null }],
};

type Handler = (url: string, init?: RequestInit) => { status?: number; body: unknown } | undefined;

function mockFetch(current: PluginsStatus, extra: Handler = () => undefined) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url, init) => {
    const custom = extra(url, init);
    if (custom) return new Response(JSON.stringify(custom.body), { status: custom.status ?? 200 });
    if (url.includes('/plugins/search')) return new Response(JSON.stringify(found), { status: 200 });
    return new Response(JSON.stringify(current), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PluginsCard />
    </QueryClientProvider>,
  );
}

const zip = () => new File([new Uint8Array([0x50, 0x4b, 5, 6])], 'wp-rocket_3.24.4.zip', { type: 'application/zip' });

describe('PluginsCard', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('busca y muestra en qué webs está cada plugin, con versión y estado', async () => {
    const fetchMock = mockFetch(status);
    renderCard();
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Plugin o tema a buscar' }), 'rocket');
    const list = await screen.findByRole('list', { name: 'Webs con WP Rocket' });
    expect(within(list).getByText('efjdev.com')).toBeInTheDocument();
    expect(within(list).getByText('activo en la red')).toBeInTheDocument();
    expect(within(list).getByText('desactivado')).toBeInTheDocument();
    expect(screen.getByText(/No se pudieron leer los plugins y temas de roto.es/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => u.endsWith('/plugins/search?q=rocket'))).toBe(true);
  });

  it('sube el ZIP y arranca la actualización solo tras escribir el slug', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const uploaded: PluginUpload = { id: 'up1', name: 'wp-rocket_3.24.4.zip', size: 4, folders: ['wp-rocket'] };
    mockFetch(status, (url, init) => {
      if (init?.method === 'POST') calls.push({ url, init });
      if (url.endsWith('/plugins/upload')) return { status: 201, body: uploaded };
      if (url.endsWith('/plugins/update')) return { status: 202, body: job };
      return undefined;
    });
    const user = userEvent.setup();
    renderCard();
    await user.type(await screen.findByRole('searchbox'), 'rocket');
    await user.click(await screen.findByRole('button', { name: /Actualizar con un ZIP/ }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Actualizar en 2 webs' });
    expect(submit).toBeDisabled();

    await user.upload(within(dialog).getByLabelText('ZIP del plugin'), zip());
    await user.click(within(dialog).getByRole('checkbox', { name: /efjdev.com/ }));
    await user.click(within(dialog).getByRole('radio', { name: /Respetar el estado/ }));
    await user.type(within(dialog).getByLabelText(/Para confirmar/), 'wp-rocke');
    expect(within(dialog).getByRole('button', { name: 'Actualizar en 1 web' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Para confirmar/), 't');
    await user.click(within(dialog).getByRole('button', { name: 'Actualizar en 1 web' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['upload', 'update']);
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers).toMatchObject({ 'X-EDF-Request': '1', 'Content-Type': 'application/zip', 'X-File-Name': 'wp-rocket_3.24.4.zip' });
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ type: 'plugin', uploadId: 'up1', slug: 'wp-rocket', siteIds: [9], activate: 'keep', confirm: 'wp-rocket' });
    expect(toast.success).toHaveBeenCalledWith('Actualizando wp-rocket', expect.anything());
  });

  it('un tema sale marcado, no ofrece activarlo y se actualiza respetando su estado', async () => {
    const divi: PluginSearchResult = {
      results: [{ type: 'theme', slug: 'Divi', title: 'Divi', sites: [{ id: 1, host: 'efjdev.com', url: 'https://efjdev.com', version: '4.27.0', status: 'parent' }] }],
      failed: [],
    };
    const bodies: unknown[] = [];
    mockFetch(status, (url, init) => {
      if (url.includes('/plugins/search')) return { body: divi };
      if (url.endsWith('/plugins/upload')) return { status: 201, body: { id: 'up2', name: 'Divi.zip', size: 4, folders: ['Divi'] } };
      if (url.endsWith('/plugins/update')) {
        bodies.push(JSON.parse(String(init?.body)));
        return { status: 202, body: { ...job, type: 'theme', slug: 'Divi' } };
      }
      return undefined;
    });
    const user = userEvent.setup();
    renderCard();
    await user.type(await screen.findByRole('searchbox'), 'divi');
    const webs = await screen.findByRole('list', { name: 'Webs con Divi' });
    expect(webs).toHaveTextContent('tema padre del activo');
    expect(screen.getByText('Tema')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Actualizar con un ZIP/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading')).toHaveTextContent('Actualizar el tema Divi');
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    await user.upload(within(dialog).getByLabelText('ZIP del tema'), zip());
    await user.type(within(dialog).getByLabelText(/Para confirmar/), 'Divi');
    await user.click(within(dialog).getByRole('button', { name: 'Actualizar en 1 web' }));
    await waitFor(() => expect(bodies).toEqual([{ type: 'theme', uploadId: 'up2', slug: 'Divi', siteIds: [1], activate: 'keep', confirm: 'Divi' }]));
  });

  it('un plugin en una carpeta doble avisa de que se corrige y comprueba la carpeta de fuera del ZIP', async () => {
    const slug = 'divi-mega-menu/divi-mega-menu';
    const mega: PluginSearchResult = {
      results: [{ type: 'plugin', slug, title: 'Divi Mega Menu', sites: [{ id: 2, host: 'efjdefrutos.com', url: 'https://efjdefrutos.com', version: '3.7.0', status: 'active' }] }],
      failed: [],
    };
    const bodies: unknown[] = [];
    mockFetch(status, (url, init) => {
      if (url.includes('/plugins/search')) return { body: mega };
      if (url.endsWith('/plugins/upload')) return { status: 201, body: { id: 'up3', name: 'divi-mega-menu.zip', size: 4, folders: ['divi-mega-menu'] } };
      if (url.endsWith('/plugins/update')) {
        bodies.push(JSON.parse(String(init?.body)));
        return { status: 202, body: { ...job, slug } };
      }
      return undefined;
    });
    const user = userEvent.setup();
    renderCard();
    await user.type(await screen.findByRole('searchbox'), 'mega');
    await user.click(await screen.findByRole('button', { name: /Actualizar con un ZIP/ }));
    const dialog = await screen.findByRole('dialog');
    const note = within(dialog).getByRole('note', { name: 'Carpeta doble' });
    expect(note).toHaveTextContent('quedará en plugins/divi-mega-menu/');
    await user.click(within(dialog).getByRole('radio', { name: /Respetar el estado/ }));
    expect(note).toHaveTextContent('lo vuelve a activar donde estaba activo');
    await user.upload(within(dialog).getByLabelText('ZIP del plugin'), zip());
    await user.type(within(dialog).getByLabelText(/Para confirmar/), slug);
    await user.click(within(dialog).getByRole('button', { name: 'Actualizar en 1 web' }));
    await waitFor(() => expect(bodies).toEqual([{ type: 'plugin', uploadId: 'up3', slug, siteIds: [2], activate: 'keep', confirm: slug }]));
  });

  it('no actualiza si el ZIP no trae la carpeta del plugin', async () => {
    const calls: string[] = [];
    mockFetch(status, (url, init) => {
      if (init?.method === 'POST') calls.push(url.split('/').pop()!);
      if (url.endsWith('/plugins/upload')) return { status: 201, body: { id: 'up', name: 'x.zip', size: 4, folders: ['otro'] } };
      return undefined;
    });
    const user = userEvent.setup();
    renderCard();
    await user.type(await screen.findByRole('searchbox'), 'rocket');
    await user.click(await screen.findByRole('button', { name: /Actualizar con un ZIP/ }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText('ZIP del plugin'), zip());
    await user.type(within(dialog).getByLabelText(/Para confirmar/), 'wp-rocket');
    await user.click(within(dialog).getByRole('button', { name: 'Actualizar en 2 webs' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('no está la carpeta «wp-rocket» (contiene: otro)');
    expect(calls).toEqual(['upload']);
  });

  it('sin subida posible lo explica y desactiva el botón; enseña el progreso de la actualización en marcha', async () => {
    mockFetch({ ...status, uploadProblem: 'El servicio tiene PrivateTmp=true', job });
    renderCard();
    await userEvent.type(await screen.findByRole('searchbox'), 'rocket');
    expect(await screen.findByRole('button', { name: /Actualizar con un ZIP/ })).toBeDisabled();
    expect(screen.getByText(/El servicio tiene PrivateTmp=true/)).toBeInTheDocument();
    const panel = screen.getByRole('region', { name: 'Última actualización' });
    expect(panel).toHaveTextContent('Actualizando: wp-rocket');
    expect(within(panel).getByLabelText('En marcha')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar lista' })).toBeDisabled();
  });

  it('sin lista todavía, ofrece leerla', async () => {
    const fetchMock = mockFetch({ ...status, inventoryAt: null, sites: 0 }, (url) => (url.endsWith('/plugins/refresh') ? { status: 202, body: { refreshing: true } } : undefined));
    renderCard();
    expect(await screen.findByText(/Todavía no se han leído los plugins/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar lista' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => u.endsWith('/plugins/refresh') && i?.method === 'POST')).toBe(true));
    expect(toast.success).toHaveBeenCalled();
  });
});

describe('PluginsCard: subida rechazada por nginx', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('explica cómo subir el límite de tamaño', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
      if (url.includes('/plugins/search')) return new Response(JSON.stringify(found), { status: 200 });
      if (url.endsWith('/plugins/upload')) return new Response('<html>413 Request Entity Too Large</html>', { status: 413, statusText: 'Request Entity Too Large' });
      return new Response(JSON.stringify(status), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderCard();
    await user.type(await screen.findByRole('searchbox'), 'rocket');
    await user.click(await screen.findByRole('button', { name: /Actualizar con un ZIP/ }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText('ZIP del plugin'), zip());
    await user.type(within(dialog).getByLabelText(/Para confirmar/), 'wp-rocket');
    await user.click(within(dialog).getByRole('button', { name: 'Actualizar en 2 webs' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('client_max_body_size 100m');
  });
});
