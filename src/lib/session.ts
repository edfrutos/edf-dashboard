import { API_BASE } from '@/api/client';

/**
 * Cierra la sesión: borra los datos que la PWA guarda para verlos sin conexión y abre la
 * dirección con la que el servidor hace que el navegador olvide la contraseña (server/logout.js).
 */
export async function logout(): Promise<void> {
  try {
    await globalThis.caches?.delete('api');
  } catch {
    // Sin acceso a la caché (modo privado): se cierra la sesión igualmente
  }
  // getRandomValues y no randomUUID, que no existe fuera de HTTPS o localhost
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  window.location.assign(`${API_BASE}/logout?id=${id}`);
}
