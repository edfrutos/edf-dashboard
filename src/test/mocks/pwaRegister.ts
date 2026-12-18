/**
 * Sustituto de virtual:pwa-register/react en Vitest (el plugin PWA no se carga en los tests).
 * Los tests controlan su estado con vi.mocked(useRegisterSW).
 */
import { vi } from 'vitest';

export const useRegisterSW = vi.fn(() => ({
  needRefresh: [false, () => {}] as [boolean, (v: boolean) => void],
  offlineReady: [false, () => {}] as [boolean, (v: boolean) => void],
  updateServiceWorker: async () => {},
}));
