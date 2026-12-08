import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Bell, Search, RefreshCw, User, ShieldAlert, ShieldX } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { useDomains, useForceMockData } from '@/api/queries';
import { mockDomains } from '@/data/mockData';
import { describeSslAlert, getSslAlerts, type SslAlert } from '@/lib/sslAlerts';

/** Alertas que se listan en la campana; el resto se ve en /ssl. */
const MAX_ALERTS_SHOWN = 8;

function AlertIcon({ kind }: { kind: SslAlert['kind'] }) {
  return kind === 'expiring'
    ? <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
    : <ShieldX className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />;
}

export function Header() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const qFromUrl = searchParams.get('q') ?? '';
  const [searchValue, setSearchValue] = useState(qFromUrl);
  // Si cambia ?q en la URL (navegación, atrás/adelante), el campo se sincroniza.
  // Se ajusta durante el render en lugar de con un efecto (evita un render extra).
  const [prevQ, setPrevQ] = useState(qFromUrl);
  if (qFromUrl !== prevQ) {
    setPrevQ(qFromUrl);
    setSearchValue(qFromUrl);
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchValue.trim();
    if (q) {
      navigate(`/dominios?q=${encodeURIComponent(q)}`);
    } else {
      navigate('/dominios');
    }
  };

  // Alertas SSL: solo con datos reales (o el modo demo explícito). Si la API falla, las
  // páginas muestran datos de ejemplo, pero avisar de certificados ficticios confundiría.
  const forceMock = useForceMockData();
  const { data: domains, isError: domainsError } = useDomains();
  const sslAlerts = useMemo(
    () => getSslAlerts(forceMock ? mockDomains : domains),
    [forceMock, domains],
  );
  const alertCount = sslAlerts.length;

  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      // Marca todo como obsoleto y espera a que terminen las consultas activas;
      // throwOnError hace que un fallo de recarga llegue al catch.
      await queryClient.invalidateQueries({ refetchType: 'active' }, { throwOnError: true });
      toast.success('Datos actualizados');
    } catch (err) {
      toast.error('No se pudieron actualizar los datos', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleCerrarSesion = () => {
    toast.success('Sesión cerrada');
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-background/95 backdrop-blur-sm px-6">
      {/* Search */}
      <form onSubmit={handleSearch} className="relative w-80">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Buscar dominios..."
          aria-label="Buscar dominios"
          className="pl-10 bg-secondary border-border"
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
        />
      </form>

      {/* Actions */}
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          onClick={handleRefresh}
          disabled={refreshing}
          title={refreshing ? 'Actualizando…' : 'Actualizar datos'}
          aria-busy={refreshing}
        >
          <RefreshCw className={cn('h-5 w-5', refreshing && 'animate-spin')} />
        </Button>
        
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative text-muted-foreground hover:text-foreground"
              title="Notificaciones"
              aria-label={alertCount > 0 ? `Notificaciones: ${alertCount} alertas SSL` : 'Notificaciones'}
            >
              <Bell className="h-5 w-5" />
              {alertCount > 0 && (
                <span
                  className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground"
                  aria-hidden
                >
                  {alertCount > 9 ? '9+' : alertCount}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80 bg-popover border-border">
            <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {alertCount === 0 ? (
              <div className="px-2 py-4 text-center text-sm text-muted-foreground">
                {domainsError && !forceMock
                  ? 'No se pudo comprobar el estado de los certificados'
                  : 'No hay notificaciones nuevas'}
              </div>
            ) : (
              <>
                {sslAlerts.slice(0, MAX_ALERTS_SHOWN).map((alert) => (
                  <DropdownMenuItem
                    key={alert.domainId}
                    className="items-start gap-2"
                    onClick={() => navigate(`/ssl?q=${encodeURIComponent(alert.domainName)}`)}
                  >
                    <AlertIcon kind={alert.kind} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{alert.domainName}</p>
                      <p className="text-xs text-muted-foreground">{describeSslAlert(alert)}</p>
                    </div>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="justify-center text-sm" onClick={() => navigate('/ssl')}>
                  {alertCount > MAX_ALERTS_SHOWN
                    ? `Ver las ${alertCount} alertas en SSL`
                    : 'Ver certificados SSL'}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
              <User className="h-5 w-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 bg-popover border-border">
            <DropdownMenuLabel>Mi Cuenta</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/perfil')}>Perfil</DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/configuracion')}>Configuración</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive" onClick={handleCerrarSesion}>
              Cerrar sesión
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
