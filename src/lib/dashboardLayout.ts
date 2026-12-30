/**
 * Disposición personalizable del panel principal: qué widgets se ven, en qué orden y con qué ancho.
 * Se guarda en localStorage (por navegador); lo guardado se valida y se completa con los valores
 * por defecto, así que añadir o quitar widgets en el futuro no rompe disposiciones antiguas.
 */

export type WidgetId = 'stats' | 'domains' | 'server' | 'updates' | 'history' | 'activity' | 'logs';

/** Ancho en la rejilla de 3 columnas (en pantallas pequeñas todos ocupan el ancho completo) */
export type WidgetSize = 'third' | 'two-thirds' | 'full';

export interface WidgetDefinition {
  id: WidgetId;
  title: string;
  description: string;
  sizes: WidgetSize[];
}

export interface WidgetConfig {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
}

export interface DashboardLayout {
  widgets: WidgetConfig[];
  /** Vista del widget de dominios */
  domainsView: 'cards' | 'table';
}

export const WIDGETS: Record<WidgetId, WidgetDefinition> = {
  stats: { id: 'stats', title: 'Resumen', description: 'Dominios, certificados SSL, alertas y ancho de banda', sizes: ['full'] },
  domains: { id: 'domains', title: 'Dominios', description: 'Tarjetas o tabla con todos los dominios', sizes: ['two-thirds', 'full'] },
  server: { id: 'server', title: 'Estado del servidor', description: 'CPU, RAM, disco, uptime y servicios', sizes: ['third', 'two-thirds', 'full'] },
  updates: { id: 'updates', title: 'Actualizaciones de WordPress', description: 'Plugins y temas con versión nueva en cada web', sizes: ['third', 'two-thirds', 'full'] },
  history: { id: 'history', title: 'Histórico', description: 'CPU, RAM y disco de las últimas 24 h o 7 días', sizes: ['third', 'two-thirds', 'full'] },
  activity: { id: 'activity', title: 'Actividad reciente', description: 'Últimas acciones del Registro de acciones de Plesk', sizes: ['two-thirds', 'full'] },
  logs: { id: 'logs', title: 'Registros del servidor', description: 'Final de los ficheros de log (errores y avisos)', sizes: ['two-thirds', 'full'] },
};

export const SIZE_LABELS: Record<WidgetSize, string> = {
  third: 'Un tercio',
  'two-thirds': 'Dos tercios',
  full: 'Ancho completo',
};

/** Igual que el panel antes de ser personalizable, más las actualizaciones; los widgets de /servidor, disponibles pero ocultos */
export const DEFAULT_LAYOUT: DashboardLayout = {
  widgets: [
    { id: 'stats', visible: true, size: 'full' },
    { id: 'domains', visible: true, size: 'two-thirds' },
    { id: 'server', visible: true, size: 'third' },
    { id: 'updates', visible: true, size: 'full' },
    { id: 'history', visible: false, size: 'full' },
    { id: 'activity', visible: false, size: 'full' },
    { id: 'logs', visible: false, size: 'full' },
  ],
  domainsView: 'cards',
};

export const STORAGE_KEY = 'edf-dashboard:layout';

const isWidgetId = (v: unknown): v is WidgetId => typeof v === 'string' && v in WIDGETS;

/**
 * Convierte cualquier valor (lo guardado, posiblemente de otra versión o manipulado) en una
 * disposición válida: descarta widgets desconocidos o repetidos, corrige anchos no permitidos y
 * añade al final, con su valor por defecto, los widgets que falten.
 */
export function sanitizeLayout(raw: unknown): DashboardLayout {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof DashboardLayout, unknown>>;
  const defaults = new Map(DEFAULT_LAYOUT.widgets.map((w) => [w.id, w]));
  const seen = new Set<WidgetId>();
  const widgets: WidgetConfig[] = [];

  for (const item of Array.isArray(input.widgets) ? input.widgets : []) {
    const id = (item as { id?: unknown })?.id;
    if (!isWidgetId(id) || seen.has(id)) continue;
    seen.add(id);
    const def = defaults.get(id)!;
    const size = (item as { size?: unknown }).size;
    const visible = (item as { visible?: unknown }).visible;
    widgets.push({
      id,
      visible: typeof visible === 'boolean' ? visible : def.visible,
      size: WIDGETS[id].sizes.includes(size as WidgetSize) ? (size as WidgetSize) : def.size,
    });
  }
  for (const def of DEFAULT_LAYOUT.widgets) {
    if (!seen.has(def.id)) widgets.push({ ...def });
  }

  return {
    widgets,
    domainsView: input.domainsView === 'table' ? 'table' : DEFAULT_LAYOUT.domainsView,
  };
}

export function loadLayout(storage: Pick<Storage, 'getItem'> | null = safeStorage()): DashboardLayout {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return sanitizeLayout(raw ? JSON.parse(raw) : null);
  } catch {
    return sanitizeLayout(null);
  }
}

export function saveLayout(layout: DashboardLayout, storage: Pick<Storage, 'setItem'> | null = safeStorage()) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Modo privado o cuota llena: la disposición vale para esta sesión
  }
}

/** localStorage puede lanzar con las cookies bloqueadas */
function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function updateWidget(layout: DashboardLayout, id: WidgetId, change: Partial<WidgetConfig>): DashboardLayout {
  return { ...layout, widgets: layout.widgets.map((w) => (w.id === id ? { ...w, ...change } : w)) };
}

export const setVisible = (layout: DashboardLayout, id: WidgetId, visible: boolean) => updateWidget(layout, id, { visible });

export function setSize(layout: DashboardLayout, id: WidgetId, size: WidgetSize): DashboardLayout {
  return WIDGETS[id].sizes.includes(size) ? updateWidget(layout, id, { size }) : layout;
}

/** Mueve un widget una posición (-1 arriba, +1 abajo); en los extremos no cambia nada */
export function moveWidget(layout: DashboardLayout, id: WidgetId, direction: -1 | 1): DashboardLayout {
  const from = layout.widgets.findIndex((w) => w.id === id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= layout.widgets.length) return layout;
  const widgets = [...layout.widgets];
  [widgets[from], widgets[to]] = [widgets[to], widgets[from]];
  return { ...layout, widgets };
}

export const isDefaultLayout = (layout: DashboardLayout) => JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT);
