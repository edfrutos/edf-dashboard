import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_LAYOUT, STORAGE_KEY, loadLayout, saveLayout, type DashboardLayout } from '@/lib/dashboardLayout';

/** Disposición del panel principal guardada en este navegador, sincronizada entre pestañas */
export function useDashboardLayout() {
  const [layout, setLayoutState] = useState<DashboardLayout>(() => loadLayout());

  const setLayout = useCallback((update: DashboardLayout | ((prev: DashboardLayout) => DashboardLayout)) => {
    setLayoutState((prev) => {
      const next = typeof update === 'function' ? update(prev) : update;
      saveLayout(next);
      return next;
    });
  }, []);

  const reset = useCallback(() => setLayout(DEFAULT_LAYOUT), [setLayout]);

  // Otra pestaña cambió la disposición
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) setLayoutState(loadLayout());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return { layout, setLayout, reset };
}
