import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CustomizeDashboardDialog } from '@/components/dashboard/CustomizeDashboardDialog';
import { DEFAULT_LAYOUT, type DashboardLayout } from '@/lib/dashboardLayout';

function Harness({ onReset = vi.fn() }: { onReset?: () => void }) {
  const [layout, setLayout] = useState<DashboardLayout>(DEFAULT_LAYOUT);
  return (
    <>
      <CustomizeDashboardDialog layout={layout} onChange={setLayout} onReset={() => { onReset(); setLayout(DEFAULT_LAYOUT); }} />
      <output data-testid="layout">{layout.widgets.map((w) => `${w.id}:${w.visible ? 'on' : 'off'}:${w.size}`).join(' ')}</output>
    </>
  );
}

const state = () => screen.getByTestId('layout').textContent;
const rows = () => within(screen.getByRole('list', { name: 'Widgets del panel' })).getAllByRole('listitem');

async function open() {
  render(<Harness />);
  await userEvent.click(screen.getByRole('button', { name: 'Personalizar' }));
}

describe('CustomizeDashboardDialog', () => {
  it('lista los widgets en orden, con los ocultos marcados', async () => {
    await open();
    expect(rows().map((r) => r.querySelector('p')?.textContent)).toEqual([
      'Resumen', 'Dominios', 'Estado del servidor', 'Actualizaciones de WordPress', 'Histórico', 'Actividad reciente', 'Registros del servidor',
    ]);
    expect(screen.getByRole('button', { name: 'Mostrar Histórico' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Ocultar Resumen' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('muestra, oculta y reordena', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar Histórico' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar Resumen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Subir Estado del servidor' }));
    expect(state()).toBe('stats:off:full server:on:third domains:on:two-thirds updates:on:full history:on:full activity:off:full logs:off:full');
    // Los extremos no se pueden mover más allá
    expect(screen.getByRole('button', { name: 'Subir Resumen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Registros del servidor' })).toBeDisabled();
  });

  it('cambia el ancho solo entre los permitidos', async () => {
    await open();
    // El resumen solo admite ancho completo: no hay selector
    expect(screen.queryByRole('combobox', { name: 'Ancho de Resumen' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Ancho de Estado del servidor' }));
    await userEvent.click(screen.getByRole('option', { name: 'Ancho completo' }));
    expect(state()).toContain('server:on:full');
  });

  it('restablece la disposición por defecto', async () => {
    const onReset = vi.fn();
    render(<Harness onReset={onReset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Personalizar' }));
    const reset = screen.getByRole('button', { name: 'Restablecer' });
    expect(reset).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar Histórico' }));
    await userEvent.click(reset);
    expect(onReset).toHaveBeenCalled();
    expect(state()).toContain('history:off');
  });
});
