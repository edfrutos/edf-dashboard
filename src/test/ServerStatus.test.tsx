import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ServerStatus } from '@/components/dashboard/ServerStatus';
import type { ServerStats } from '@/types/domain';

const base: ServerStats = {
  cpuUsage: 23, cpuUsageNote: 'exact', ramUsage: 6, ramTotal: 16, diskUsage: 180, diskTotal: 500,
  uptime: '3d 2h', hostname: 'srv.test', os: 'Ubuntu 24.04', pleskVersion: '18.0.70',
  services: null, metricsAvailable: true,
};

function renderStatus(stats: Partial<ServerStats> = {}) {
  return render(
    <TooltipProvider delayDuration={0}>
      <ServerStatus stats={{ ...base, ...stats }} />
    </TooltipProvider>,
  );
}

/** Fila de una barra de uso: el texto del valor está junto a su etiqueta. */
const valueOf = (label: string) => screen.getByText(label).closest('div')!.parentElement!.querySelector('.font-mono')!;

describe('ServerStatus', () => {
  it('muestra los datos del servidor y el uso de cada recurso', () => {
    renderStatus();
    expect(screen.getByText('srv.test')).toBeInTheDocument();
    expect(screen.getByText('3d 2h')).toBeInTheDocument();
    expect(valueOf('CPU')).toHaveTextContent('23% / 100%');
    expect(valueOf('RAM')).toHaveTextContent('6 GB / 16 GB');
    expect(valueOf('Disco')).toHaveTextContent('180 GB / 500 GB');
  });

  it('sin métricas muestra N/D en lugar de inventar valores', () => {
    renderStatus({ cpuUsage: null, ramUsage: null, ramTotal: null, diskUsage: null, diskTotal: null, uptime: null });
    expect(valueOf('CPU')).toHaveTextContent('N/D');
    expect(valueOf('RAM')).toHaveTextContent('N/D');
    expect(valueOf('Disco')).toHaveTextContent('N/D');
    expect(screen.getAllByText('N/D')).toHaveLength(4); // + uptime
  });

  it('colorea el uso: aviso por encima del 70 % y crítico por encima del 90 %', () => {
    renderStatus({ cpuUsage: 95, ramUsage: 12, ramTotal: 16 });
    expect(valueOf('CPU')).toHaveClass('text-destructive');
    expect(valueOf('RAM')).toHaveClass('text-warning'); // 75 %
    expect(valueOf('Disco')).toHaveClass('text-foreground'); // 36 %
  });

  it('explica en el tooltip si la CPU es una estimación', async () => {
    renderStatus({ cpuUsageNote: 'estimated' });
    await userEvent.hover(screen.getByLabelText('Más información'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/Estimación a partir de la carga media/);
  });

  it('cuenta los servicios sin incluir los detenidos a propósito', () => {
    renderStatus({
      services: [
        { id: 'web', title: 'Apache', state: 'running' },
        { id: 'smtp', title: 'Postfix', state: 'stopped' },
        { id: 'dns', title: 'BIND', state: 'running' },
        { id: 'fail2ban', title: 'Fail2Ban', state: 'stopped', expectedStopped: true },
      ],
    });
    expect(screen.getByText(/2\/3 en marcha/)).toHaveClass('text-warning');
    expect(screen.getByText(/1 desactivado/)).toBeInTheDocument();
    const fail2ban = screen.getByText('Fail2Ban').closest('li')!;
    expect(within(fail2ban).getByText('detenido (esperado)')).toBeInTheDocument();
    const postfix = screen.getByText('Postfix').closest('li')!;
    expect(within(postfix).getByText('detenido')).toHaveClass('text-destructive');
  });

  it('sin datos de servicios explica qué falta configurar', () => {
    renderStatus({ services: null });
    expect(screen.getByText(/requiere PLESK_USER y PLESK_PASSWORD/)).toBeInTheDocument();
  });
});
