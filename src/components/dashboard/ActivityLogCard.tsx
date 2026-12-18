import { useMemo, useState } from 'react';
import { ListChecks, Loader2, Search } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useForceMockData, useServerActivity } from '@/api/queries';
import { mockServerActivity } from '@/data/mockData';
import { cn } from '@/lib/utils';
import { formatInstant } from '@/lib/metricsHistory';
import {
  actionClassLabel,
  actionTone,
  actionTypeLabel,
  filterActionLog,
  formatRelative,
  type ActionTone,
} from '@/lib/actionLog';

const toneClass: Record<ActionTone, string> = {
  create: 'bg-success/20 text-success border-success/30',
  delete: 'bg-destructive/20 text-destructive border-destructive/30',
  warning: 'bg-warning/20 text-warning border-warning/30',
  neutral: 'bg-muted text-muted-foreground border-muted',
};

/** Últimas acciones del Registro de acciones de Plesk: quién cambió qué, cuándo y desde qué IP */
export function ActivityLogCard() {
  const forceMock = useForceMockData();
  const { data, isLoading, isError, dataUpdatedAt } = useServerActivity();
  const usingSampleData = forceMock || isError;
  const [sampleNow] = useState(() => Date.now());
  const [query, setQuery] = useState('');

  const activity = useMemo(() => (usingSampleData ? mockServerActivity(sampleNow) : data), [usingSampleData, data, sampleNow]);
  // Respuesta inesperada (p. ej. un proxy intermedio): se trata como registro vacío
  const events = useMemo(() => (Array.isArray(activity?.events) ? activity.events : []), [activity]);
  const visible = useMemo(() => filterActionLog(events, query), [events, query]);
  // Las fechas relativas se calculan respecto a la llegada de los datos, igual que el histórico
  const now = usingSampleData ? sampleNow : dataUpdatedAt;
  const unavailable = !usingSampleData && activity?.available === false;

  return (
    <Card className="bg-card border-border">
      <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <ListChecks className="h-4 w-4 text-muted-foreground" />
            Actividad reciente
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {usingSampleData
              ? 'Datos de ejemplo (API no disponible)'
              : `Últimas acciones del Registro de acciones de Plesk${events.length ? ` (${events.length})` : ''}`}
          </p>
        </div>
        {!unavailable && events.length > 0 && (
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por objeto, usuario o IP"
              aria-label="Filtrar actividad"
              className="h-9 bg-secondary pl-8"
            />
          </div>
        )}
      </CardHeader>
      <CardContent>
        {isLoading && !usingSampleData ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando actividad" />
          </div>
        ) : unavailable ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin registro de actividad: el servidor necesita <code className="font-mono">PLESK_USER</code> y{' '}
            <code className="font-mono">PLESK_PASSWORD</code> (de un administrador) para leer el Registro de acciones de Plesk.
          </p>
        ) : events.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Plesk no tiene acciones registradas.</p>
        ) : visible.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Ninguna acción coincide con «{query.trim()}».</p>
        ) : (
          <div className="max-h-96 overflow-auto rounded-md border border-border">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead>Cuándo</TableHead>
                  <TableHead>Acción</TableHead>
                  <TableHead>Objeto</TableHead>
                  <TableHead>Usuario</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((e) => (
                  <TableRow key={e.id} className="border-border text-sm">
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {e.time === null ? (
                        'N/D'
                      ) : (
                        <time dateTime={new Date(e.time).toISOString()} title={formatInstant(e.time)}>
                          {formatRelative(e.time, now)}
                        </time>
                      )}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          'inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium',
                          toneClass[actionTone(e.type)],
                        )}
                      >
                        {actionTypeLabel(e.type)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs text-muted-foreground">{actionClassLabel(e.class)}</div>
                      <div className="break-all font-mono text-xs text-foreground">{e.objectId || '—'}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{e.user || <span className="text-muted-foreground">Sistema</span>}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">{e.host || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
