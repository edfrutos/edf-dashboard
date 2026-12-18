/**
 * Estado de la conexión con el backend según las respuestas de la API (no solo navigator.onLine,
 * que sigue a true con wifi pero sin llegar al servidor):
 * - online: la última respuesta llegó de la red
 * - cached: la red falló y el service worker respondió con datos guardados (`since`: su fecha)
 * - unreachable: la red falló y no había nada guardado
 */
export type ConnectionState =
  | { status: 'online' }
  | { status: 'cached'; since: number | null }
  | { status: 'unreachable' };

/** Cabecera que añade el service worker a las respuestas servidas desde su caché (vite.config.ts) */
export const SERVED_FROM_CACHE_HEADER = 'X-Served-From-Cache';

let state: ConnectionState = { status: 'online' };
const listeners = new Set<() => void>();

function set(next: ConnectionState) {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  listeners.forEach((l) => l());
}

export function reportApiResponse(res: Response) {
  if (res.headers.get(SERVED_FROM_CACHE_HEADER)) {
    const date = Date.parse(res.headers.get('Date') ?? '');
    // Si ya se sabía que era caché, se conserva la fecha más antigua: los datos son como mucho de entonces
    const prev = state.status === 'cached' ? state.since : null;
    const since = Number.isFinite(date) ? (prev !== null ? Math.min(prev, date) : date) : prev;
    set({ status: 'cached', since });
  } else {
    set({ status: 'online' });
  }
}

/** fetch rechazó la petición: sin red y sin respuesta guardada */
export function reportApiNetworkError() {
  // Si otras peticiones sí tienen datos guardados, el aviso relevante es el de la caché
  if (state.status !== 'cached') set({ status: 'unreachable' });
}

export function getConnectionState(): ConnectionState {
  return state;
}

export function subscribeConnection(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Solo para tests */
export function resetConnectionState() {
  state = { status: 'online' };
}
