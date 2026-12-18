import { useSyncExternalStore } from 'react';
import { getConnectionState, subscribeConnection, type ConnectionState } from '@/lib/connection';

function subscribeNavigator(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

/** true si el navegador cree tener conexión (navigator.onLine), y se actualiza al cambiar */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeNavigator, () => navigator.onLine, () => true);
}

/** Estado de la conexión con el backend según las últimas respuestas de la API */
export function useConnectionState(): ConnectionState {
  return useSyncExternalStore(subscribeConnection, getConnectionState, getConnectionState);
}
