import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Bell, Search, RefreshCw, User } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useState } from 'react';
import { cn } from '@/lib/utils';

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
            >
              <Bell className="h-5 w-5" />
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-destructive" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72 bg-popover border-border">
            <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <div className="px-2 py-4 text-center text-sm text-muted-foreground">
              No hay notificaciones nuevas
            </div>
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
