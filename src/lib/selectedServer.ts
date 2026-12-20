/**
 * Servidor que muestra el panel. Se guarda en este navegador y se sincroniza entre pestañas.
 */
const STORAGE_KEY = 'edf-dashboard:server';

/** El servidor del .env: es el que responde la API si no se indica otro */
export const PRIMARY_SERVER_ID = 'principal';

const listeners = new Set<() => void>();

function read(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || PRIMARY_SERVER_ID;
  } catch {
    return PRIMARY_SERVER_ID; // cookies bloqueadas
  }
}

let selected = read();

export const getSelectedServer = () => selected;

export function selectServer(id: string) {
  selected = id;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* solo dura lo que esta pestaña */
  }
  listeners.forEach((l) => l());
}

export function subscribeSelectedServer(listener: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    selected = read();
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}
