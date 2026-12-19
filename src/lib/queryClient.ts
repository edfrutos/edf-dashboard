import { QueryClient } from '@tanstack/react-query';

/**
 * Cliente de React Query de la app.
 *
 * networkMode 'always': pide siempre a la red, aunque el navegador crea no tenerla. Sin conexión
 * responde la caché del service worker con los últimos datos y, si no hay nada guardado, la consulta
 * acaba en error y la página lo rotula como datos de ejemplo. Con el modo por defecto ('online') la
 * consulta quedaría en pausa sin error, y la página mostraría los datos de ejemplo como si fueran en vivo.
 */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 2,
        retryDelay: 1000,
        refetchOnWindowFocus: false,
        networkMode: 'always',
      },
      mutations: {
        networkMode: 'always',
      },
    },
  });
}
