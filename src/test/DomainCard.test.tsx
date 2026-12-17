import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DomainCard } from '@/components/dashboard/DomainCard';
import { useConfig } from '@/api/queries';
import type { Domain } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useConfig: vi.fn() }));

function domain(extra: Partial<Domain> = {}): Domain {
  return {
    id: '7', name: 'tienda.es', ip: '192.0.2.1', status: 'active', sslStatus: 'valid', sslExpiry: '2027-06-01',
    domainExpiry: '2027-06-01', diskUsage: 1024, diskQuota: 10240, bandwidth: 2, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

function mockConfig(pleskPanelBase: string | null) {
  vi.mocked(useConfig).mockReturnValue({ data: { pleskPanelBase, sshHost: null } } as ReturnType<typeof useConfig>);
}

let openSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 8, 12) });
  mockConfig('https://plesk.test:8443');
  openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button'));
  return user;
}

describe('DomainCard', () => {
  it('muestra nombre, IP, disco en GB binarios y tráfico', () => {
    render(<DomainCard domain={domain()} />);
    expect(screen.getByRole('heading', { name: 'tienda.es' })).toBeInTheDocument();
    expect(screen.getByText('192.0.2.1')).toBeInTheDocument();
    expect(screen.getByText('1.0 GB / 10 GB')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('2.00 GB')).toBeInTheDocument();
    expect(screen.queryByText('Subdominio')).not.toBeInTheDocument();
  });

  it('acepta la IP como objeto de Plesk y cae a N/A si no la reconoce', () => {
    const { unmount } = render(<DomainCard domain={domain({ ip: { ipv4: '198.51.100.4' } as unknown as string })} />);
    expect(screen.getByText('198.51.100.4')).toBeInTheDocument();
    unmount();
    render(<DomainCard domain={domain({ ip: ['x'] as unknown as string })} />);
    expect(screen.getByText('N/A')).toBeInTheDocument();
  });

  it('sin cuota ni tráfico muestra N/D y no pinta la barra', () => {
    render(<DomainCard domain={domain({ diskQuota: 1, bandwidth: 0, sslExpiry: '', domainExpiry: 'no-es-fecha' })} />);
    // disco, tráfico, caducidad SSL y caducidad del dominio
    expect(screen.getAllByText('N/D')).toHaveLength(4);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('marca el tráfico compartido y el subdominio', () => {
    render(<DomainCard domain={domain({ isSubdomain: true, sharedStats: true, bandwidth: 3 })} />);
    expect(screen.getByText('Subdominio')).toBeInTheDocument();
    expect(screen.getByTitle(/compartido con su dominio principal/)).toHaveTextContent('3.00 GB*');
  });

  it('avisa de los días que quedan: SSL a 30 días o menos y dominio a 60 o menos', () => {
    const { unmount } = render(<DomainCard domain={domain({ sslExpiry: '2026-12-20', domainExpiry: '2027-01-20' })} />);
    expect(screen.getByText('(12d)')).toBeInTheDocument();
    expect(screen.getByText('(43d)')).toBeInTheDocument();
    unmount();

    // Fuera de plazo o ya vencido: sin contador
    render(<DomainCard domain={domain({ sslExpiry: '2026-12-01', domainExpiry: '2027-03-01' })} />);
    expect(screen.queryByText(/^\(\d+d\)$/)).not.toBeInTheDocument();
  });

  it('el menú abre el sitio, la configuración y la renovación de SSL en Plesk', async () => {
    render(<DomainCard domain={domain({ pleskOverviewType: 'site' })} />);
    let user = await openMenu();
    await user.click(await screen.findByRole('menuitem', { name: 'Abrir sitio' }));
    expect(openSpy).toHaveBeenLastCalledWith('https://tienda.es', '_blank', 'noopener,noreferrer');

    user = await openMenu();
    await user.click(await screen.findByRole('menuitem', { name: 'Configurar' }));
    expect(openSpy).toHaveBeenLastCalledWith('https://plesk.test:8443/smb/web/overview/id/7/type/site', '_blank', 'noopener,noreferrer');

    user = await openMenu();
    await user.click(await screen.findByRole('menuitem', { name: 'Renovar SSL' }));
    expect(openSpy).toHaveBeenLastCalledWith('https://plesk.test:8443/modules/sslit/index.php/index/certificate/id/7', '_blank', 'noopener,noreferrer');
  });

  it('sin PLESK_URL desactiva las acciones que llevan a Plesk', async () => {
    mockConfig(null);
    render(<DomainCard domain={domain()} />);
    await openMenu();
    expect(await screen.findByRole('menuitem', { name: 'Configurar' })).toHaveAttribute('data-disabled');
    expect(screen.getByRole('menuitem', { name: 'Renovar SSL' })).toHaveAttribute('data-disabled');
    expect(screen.getByRole('menuitem', { name: 'Abrir sitio' })).not.toHaveAttribute('data-disabled');
  });
});
