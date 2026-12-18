import { useEffect } from 'react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Con el panel abierto días seguidos, busca versión nueva cada hora (el CD despliega en cada merge) */
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const UPDATE_TOAST_ID = 'pwa-update';

/**
 * Registra el service worker y avisa cuando hay una versión nueva: se instala al pulsar
 * «Actualizar», no a mitad de una tarea. En desarrollo no hay service worker y no hace nada.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setInterval(() => {
        // Sin conexión la comprobación fallaría: se deja para la siguiente
        if (navigator.onLine) registration.update().catch(() => {});
      }, UPDATE_CHECK_MS);
    },
  });

  useEffect(() => {
    if (!needRefresh) return;
    toast('Hay una versión nueva del panel', {
      id: UPDATE_TOAST_ID,
      description: 'Actualiza para usarla. La página se recargará.',
      duration: Infinity,
      action: { label: 'Actualizar', onClick: () => updateServiceWorker(true) },
      cancel: { label: 'Más tarde', onClick: () => setNeedRefresh(false) },
    });
  }, [needRefresh, setNeedRefresh, updateServiceWorker]);

  useEffect(() => {
    if (!offlineReady) return;
    toast.success('El panel ya funciona sin conexión', {
      description: 'Sin red mostrará los últimos datos vistos en este dispositivo.',
    });
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  return null;
}
