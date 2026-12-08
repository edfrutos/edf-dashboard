import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DomainsTable } from '@/components/dashboard/DomainsTable';
import { useConfig } from '@/api/queries';
import type { Domain } from '@/types/domain';

vi.mock('@/api/queries', () => ({ useConfig: vi.fn() }));

function domain(id: string, name: string, extra: Partial<Domain> = {}): Domain {
  return {
    id, name, ip: '192.0.2.1', status: 'active', sslStatus: 'valid', sslExpiry: '2027-01-01',
    domainExpiry: '2027-06-01', diskUsage: 1024, diskQuota: 10240, bandwidth: 2, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

const domains = [
  domain('1', 'beta.es', { bandwidth: 5 }),
  domain('2', 'alfa.es', { bandwidth: 1 }),
  domain('3', 'gamma.es', { bandwidth: 3, diskQuota: 1, isSubdomain: true, sharedStats: true, pleskOverviewType: 'domain' }),
];

const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].querySelector('p')!.textContent);
const rowOf = (name: string) => screen.getByText(name).closest('tr')!;

let openSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.mocked(useConfig).mockReturnValue({ data: { pleskPanelBase: 'https://plesk.test:8443', sshHost: 'plesk.test' } } as ReturnType<typeof useConfig>);
  openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => vi.restoreAllMocks());

describe('DomainsTable', () => {
  it('sin orden controlado, ordena por nombre y alterna al pulsar las cabeceras', async () => {
    const user = userEvent.setup();
    render(<DomainsTable domains={domains} />);
    expect(names()).toEqual(['alfa.es', 'beta.es', 'gamma.es']);

    await user.click(screen.getByText('Ancho de banda'));
    expect(names()).toEqual(['alfa.es', 'gamma.es', 'beta.es']);
    await user.click(screen.getByText('Ancho de banda'));
    expect(names()).toEqual(['beta.es', 'gamma.es', 'alfa.es']);
  });

  it('con orden controlado avisa al padre y respeta el orden recibido', async () => {
    const onSortChange = vi.fn();
    render(<DomainsTable domains={domains} sort={{ column: 'name', direction: 'asc' }} onSortChange={onSortChange} />);
    expect(names()).toEqual(['beta.es', 'alfa.es', 'gamma.es']); // tal cual: el padre ya ordenó
    await userEvent.click(screen.getByText('Disco'));
    expect(onSortChange).toHaveBeenCalledWith({ column: 'diskUsage', direction: 'asc' });
  });

  it('muestra el disco en GB binarios y N/D sin cuota; marca el tráfico compartido', () => {
    render(<DomainsTable domains={domains} />);
    expect(within(rowOf('alfa.es')).getByText('1.0 GB')).toBeInTheDocument();
    expect(within(rowOf('gamma.es')).getByText('N/D')).toBeInTheDocument();
    const shared = within(rowOf('gamma.es')).getByTitle(/compartido con su dominio principal/);
    expect(shared).toHaveTextContent('3.00 GB*');
  });

  it('abre el sitio y la configuración de Plesk con el tipo correcto', async () => {
    const user = userEvent.setup();
    render(<DomainsTable domains={domains} />);
    await user.click(within(rowOf('alfa.es')).getByTitle('Abrir sitio'));
    expect(openSpy).toHaveBeenLastCalledWith('https://alfa.es', '_blank', 'noopener,noreferrer');

    await user.click(within(rowOf('alfa.es')).getByTitle('Configurar'));
    expect(openSpy).toHaveBeenLastCalledWith('https://plesk.test:8443/smb/web/overview/id/2/type/domain', '_blank', 'noopener,noreferrer');
    await user.click(within(rowOf('gamma.es')).getByTitle('Configurar'));
    expect(openSpy).toHaveBeenLastCalledWith('https://plesk.test:8443/smb/web/overview/id/3/type/domain', '_blank', 'noopener,noreferrer');
  });

  it('el menú de acciones abre la renovación de SSL en Plesk', async () => {
    const user = userEvent.setup();
    render(<DomainsTable domains={domains} />);
    const buttons = within(rowOf('beta.es')).getAllByRole('button');
    await user.click(buttons[buttons.length - 1]);
    await user.click(await screen.findByRole('menuitem', { name: 'Renovar SSL' }));
    expect(openSpy).toHaveBeenLastCalledWith('https://plesk.test:8443/modules/sslit/index.php/index/certificate/id/1', '_blank', 'noopener,noreferrer');
  });

  it('sin PLESK_URL desactiva las acciones que llevan a Plesk', () => {
    vi.mocked(useConfig).mockReturnValue({ data: { pleskPanelBase: null, sshHost: null } } as ReturnType<typeof useConfig>);
    render(<DomainsTable domains={domains} />);
    expect(within(rowOf('alfa.es')).getByTitle('Configurar')).toBeDisabled();
    expect(within(rowOf('alfa.es')).getByTitle('Abrir sitio')).toBeEnabled();
  });
});
