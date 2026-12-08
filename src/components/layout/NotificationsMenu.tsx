import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { Bell, Globe, ServerCrash, ShieldAlert, ShieldX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useDomains, useForceMockData, useServerStats } from '@/api/queries';
import { mockDomains, mockServerStats } from '@/data/mockData';
import { getNotifications, type DashboardNotification } from '@/lib/notifications';

/** Notificaciones que se listan; las críticas van primero, así que nunca quedan fuera por las leves. */
const MAX_SHOWN = 8;

function NotificationIcon({ notification }: { notification: DashboardNotification }) {
  const color = notification.severity === 'critical' ? 'text-destructive' : 'text-warning';
  const className = cn('mt-0.5 h-4 w-4 shrink-0', color);
  if (notification.category === 'service') return <ServerCrash className={className} aria-hidden />;
  if (notification.category === 'domain') return <Globe className={className} aria-hidden />;
  return notification.severity === 'critical'
    ? <ShieldX className={className} aria-hidden />
    : <ShieldAlert className={className} aria-hidden />;
}

export function NotificationsMenu() {
  const navigate = useNavigate();
  // Solo datos reales (o el modo demo explícito). Si la API falla, las páginas muestran datos
  // de ejemplo, pero avisar de problemas ficticios confundiría. Las consultas comparten caché
  // con las páginas: no añaden peticiones donde ya se cargan esos datos.
  const forceMock = useForceMockData();
  const { data: domains, isError: domainsError } = useDomains();
  const { data: serverStats, isError: serverError } = useServerStats();

  const notifications = useMemo(
    () =>
      getNotifications({
        domains: forceMock ? mockDomains : domains,
        services: forceMock ? mockServerStats.services : serverStats?.services,
      }),
    [forceMock, domains, serverStats],
  );
  const count = notifications.length;
  const criticalCount = notifications.filter((n) => n.severity === 'critical').length;

  const unavailable = forceMock
    ? []
    : [domainsError && 'los dominios y certificados', serverError && 'los servicios del servidor'].filter(Boolean);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative text-muted-foreground hover:text-foreground"
          title="Notificaciones"
          aria-label={count > 0 ? `Notificaciones: ${count} ${count === 1 ? 'aviso' : 'avisos'}` : 'Notificaciones'}
        >
          <Bell className="h-5 w-5" />
          {count > 0 && (
            <span
              className={cn(
                'absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none',
                criticalCount > 0 ? 'bg-destructive text-destructive-foreground' : 'bg-warning text-background',
              )}
              aria-hidden
            >
              {count > 9 ? '9+' : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 bg-popover border-border">
        <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {count === 0 && unavailable.length === 0 && (
          <div className="px-2 py-4 text-center text-sm text-muted-foreground">No hay notificaciones nuevas</div>
        )}
        {notifications.slice(0, MAX_SHOWN).map((n) => (
          <DropdownMenuItem key={n.id} className="items-start gap-2" onClick={() => navigate(n.href)}>
            <NotificationIcon notification={n} />
            <div className="min-w-0">
              <p className="truncate font-medium">{n.title}</p>
              <p className="text-xs text-muted-foreground">{n.description}</p>
            </div>
          </DropdownMenuItem>
        ))}
        {count > MAX_SHOWN && (
          <p className="px-2 py-1.5 text-center text-xs text-muted-foreground">
            y {count - MAX_SHOWN} {count - MAX_SHOWN === 1 ? 'aviso más' : 'avisos más'}
          </p>
        )}
        {unavailable.length > 0 && (
          <>
            {count > 0 && <DropdownMenuSeparator />}
            <p className="px-2 py-2 text-xs text-muted-foreground">
              No se pudo comprobar el estado de {unavailable.join(' ni de ')}.
            </p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
