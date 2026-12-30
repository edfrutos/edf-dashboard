import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  STORAGE_KEY,
  isDefaultLayout,
  loadLayout,
  moveWidget,
  sanitizeLayout,
  saveLayout,
  setSize,
  setVisible,
} from '@/lib/dashboardLayout';

const ids = (layout = DEFAULT_LAYOUT) => layout.widgets.map((w) => w.id);

describe('sanitizeLayout', () => {
  it('sin datos devuelve la disposición por defecto (la del panel de siempre)', () => {
    expect(sanitizeLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(DEFAULT_LAYOUT.widgets.filter((w) => w.visible).map((w) => w.id)).toEqual(['stats', 'domains', 'server', 'updates']);
  });

  it('conserva orden y preferencias, y añade al final los widgets que falten', () => {
    const layout = sanitizeLayout({ widgets: [{ id: 'server', visible: true, size: 'full' }, { id: 'stats', visible: false, size: 'full' }] });
    expect(ids(layout)).toEqual(['server', 'stats', 'domains', 'updates', 'history', 'activity', 'logs']);
    expect(layout.widgets[0]).toEqual({ id: 'server', visible: true, size: 'full' });
    expect(layout.widgets[1].visible).toBe(false);
  });

  it('descarta widgets desconocidos y repetidos, y corrige anchos no permitidos', () => {
    const layout = sanitizeLayout({
      widgets: [{ id: 'mapa' }, { id: 'stats', size: 'third' }, { id: 'stats', visible: false }, { id: 'logs', visible: 'sí' }],
      domainsView: 'lista',
    });
    expect(ids(layout).filter((id) => id === 'stats')).toHaveLength(1);
    expect(ids(layout)).not.toContain('mapa');
    expect(layout.widgets[0]).toEqual({ id: 'stats', visible: true, size: 'full' });
    expect(layout.widgets[1]).toEqual({ id: 'logs', visible: false, size: 'full' });
    expect(layout.domainsView).toBe('cards');
  });
});

describe('loadLayout / saveLayout', () => {
  function memoryStorage(initial?: string) {
    const data = new Map<string, string>(initial ? [[STORAGE_KEY, initial]] : []);
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  }

  it('guarda y recupera la disposición', () => {
    const storage = memoryStorage();
    const layout = { ...setVisible(DEFAULT_LAYOUT, 'logs', true), domainsView: 'table' as const };
    saveLayout(layout, storage);
    expect(loadLayout(storage)).toEqual(layout);
  });

  it('un valor guardado corrupto vuelve a la disposición por defecto', () => {
    expect(loadLayout(memoryStorage('{no es json'))).toEqual(DEFAULT_LAYOUT);
  });

  it('si el almacenamiento falla (modo privado) no lanza', () => {
    const broken = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('cuota'); } };
    expect(loadLayout(broken)).toEqual(DEFAULT_LAYOUT);
    expect(() => saveLayout(DEFAULT_LAYOUT, broken)).not.toThrow();
  });
});

describe('cambios de disposición', () => {
  it('mueve un widget y no hace nada en los extremos', () => {
    expect(ids(moveWidget(DEFAULT_LAYOUT, 'server', -1)).slice(0, 3)).toEqual(['stats', 'server', 'domains']);
    expect(moveWidget(DEFAULT_LAYOUT, 'stats', -1)).toBe(DEFAULT_LAYOUT);
    expect(moveWidget(DEFAULT_LAYOUT, 'logs', 1)).toBe(DEFAULT_LAYOUT);
  });

  it('solo acepta los anchos permitidos para cada widget', () => {
    expect(setSize(DEFAULT_LAYOUT, 'server', 'full').widgets.find((w) => w.id === 'server')?.size).toBe('full');
    expect(setSize(DEFAULT_LAYOUT, 'stats', 'third')).toBe(DEFAULT_LAYOUT);
  });

  it('detecta si la disposición es la de por defecto', () => {
    expect(isDefaultLayout(DEFAULT_LAYOUT)).toBe(true);
    expect(isDefaultLayout(setVisible(DEFAULT_LAYOUT, 'history', true))).toBe(false);
  });
});
