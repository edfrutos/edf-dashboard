import { WifiOff } from 'lucide-react';
import { useConnectionState, useOnlineStatus } from '@/hooks/useOnlineStatus';
import { formatInstant } from '@/lib/metricsHistory';

/**
 * Aviso mientras no se llega al servidor: sin red en el navegador, o con red pero con el panel
 * respondiendo desde la caché del service worker (servidor caído, VPN desconectada…).
 */
export function OfflineBanner() {
  const online = useOnlineStatus();
  const connection = useConnectionState();
  if (online && connection.status === 'online') return null;

  let message: string;
  if (connection.status === 'unreachable') {
    message = 'Sin conexión con el servidor y sin datos guardados en este dispositivo: lo que ves puede ser de ejemplo.';
  } else {
    const since = connection.status === 'cached' && connection.since !== null ? ` (del ${formatInstant(connection.since)})` : '';
    message = `Sin conexión con el servidor: se muestran los últimos datos guardados en este dispositivo${since}, que pueden estar desactualizados.`;
  }

  return (
    <div role="status" className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 px-6 py-2 text-sm text-warning">
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>{message} El panel se actualizará solo al volver la conexión.</span>
    </div>
  );
}
