import { Server } from 'lucide-react';
import { useServerId, useServers } from '@/api/queries';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { selectServer } from '@/lib/selectedServer';

/** Cambia el servidor que muestra todo el panel. Con uno solo no aparece. */
export function ServerSelector() {
  const { data: servers } = useServers();
  const serverId = useServerId();
  if (!servers || servers.length < 2) return null;

  return (
    <div className="px-4 pt-4">
      <Select value={serverId} onValueChange={selectServer}>
        <SelectTrigger aria-label="Servidor" className="border-sidebar-border bg-sidebar-accent">
          <div className="flex min-w-0 items-center gap-2">
            <Server className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate">
              <SelectValue />
            </span>
          </div>
        </SelectTrigger>
        <SelectContent>
          {servers.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** En pantallas estrechas el selector queda dentro del menú: esta barra recuerda qué servidor se ve */
export function CurrentServerBar() {
  const { data: servers } = useServers();
  const serverId = useServerId();
  if (!servers || servers.length < 2) return null;
  return (
    <p className="flex items-center gap-2 border-b border-border bg-secondary/40 px-4 py-1.5 text-xs text-muted-foreground sm:px-6 lg:hidden">
      <Server className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="truncate">{servers.find((s) => s.id === serverId)?.name}</span>
    </p>
  );
}
