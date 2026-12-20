import { useMemo, useState } from 'react';
import { FileWarning, Loader2, ScrollText, Search } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useForceMockData, useLogSources, useLogTail } from '@/api/queries';
import { mockLogSources, mockLogTail } from '@/data/mockData';
import { cn } from '@/lib/utils';
import { formatInstant } from '@/lib/metricsHistory';
import { formatRelative } from '@/lib/actionLog';
import { countByLevel, filterLogLines, formatBytes, type LogLevelFilter } from '@/lib/logs';
import type { LogLevel, LogTailUnavailable } from '@/types/domain';

/** Líneas que se piden al backend: suficiente para ver la última hora en un servidor normal */
const LOG_LINES = 200;

const LEVEL_FILTERS: { value: LogLevelFilter; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'warning', label: 'Errores y avisos' },
  { value: 'error', label: 'Solo errores' },
];

const levelClass: Record<LogLevel, string> = {
  error: 'border-l-destructive bg-destructive/5 text-foreground',
  warning: 'border-l-warning bg-warning/5 text-foreground',
  info: 'border-l-transparent text-muted-foreground',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const LEVEL_NAMES: Record<LogLevel, string> = { error: 'Error', warning: 'Aviso', info: 'Información' };

function Unavailable({ tail }: { tail: LogTailUnavailable }) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
      <FileWarning className="h-5 w-5" />
      <p>
        No se puede leer <code className="font-mono text-foreground">{tail.path}</code>: {tail.message.toLowerCase()}.
      </p>
      {tail.reason === 'permission' && (
        <p className="max-w-xl text-xs">
          Añade el usuario del panel al grupo que puede leer los logs, p. ej.{' '}
          <code className="font-mono">sudo usermod -aG adm edf-dashboard</code>, y reinicia el servicio. Consulta{' '}
          <code className="font-mono">docs/despliegue.md</code>.
        </p>
      )}
    </div>
  );
}

/** Últimas líneas de los ficheros de log que el administrador permite leer (LOG_FILES) */
export function LogsCard() {
  const forceMock = useForceMockData();
  const sourcesQuery = useLogSources();
  const usingSampleData = forceMock || sourcesQuery.isError;
  const sources = useMemo(
    () => (usingSampleData ? mockLogSources : Array.isArray(sourcesQuery.data?.sources) ? sourcesQuery.data.sources : []),
    [usingSampleData, sourcesQuery.data],
  );

  const [selected, setSelected] = useState<string | null>(null);
  const sourceId = sources.some((s) => s.id === selected) ? selected : (sources[0]?.id ?? null);
  const tailQuery = useLogTail(usingSampleData ? null : sourceId, LOG_LINES);
  const [sampleNow] = useState(() => Date.now());
  const tail = usingSampleData && sourceId ? mockLogTail(sourceId, sampleNow) : tailQuery.data;
  const now = usingSampleData ? sampleNow : tailQuery.dataUpdatedAt;

  const [level, setLevel] = useState<LogLevelFilter>('all');
  const [query, setQuery] = useState('');
  const lines = useMemo(() => (tail?.available && Array.isArray(tail.lines) ? tail.lines : []), [tail]);
  const visible = useMemo(() => filterLogLines(lines, level, query), [lines, level, query]);
  const counts = useMemo(() => countByLevel(lines), [lines]);

  const loading = !usingSampleData && (sourcesQuery.isLoading || (sourceId !== null && tailQuery.isLoading));

  return (
    <Card className="bg-card border-border">
      <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4 text-muted-foreground" />
            Registros del servidor
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {usingSampleData
              ? 'Datos de ejemplo (API no disponible)'
              : tail?.available
                ? `Últimas ${LOG_LINES} líneas de ${tail.path}`
                : 'Errores y avisos de los ficheros de log del servidor'}
          </p>
          {tail?.available && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formatBytes(tail.size)} · modificado{' '}
              <time dateTime={new Date(tail.modifiedAt).toISOString()} title={formatInstant(tail.modifiedAt)}>
                {formatRelative(tail.modifiedAt, now)}
              </time>
              {lines.length > 0 && ` · ${plural(counts.error, 'error', 'errores')}, ${plural(counts.warning, 'aviso', 'avisos')}`}
            </p>
          )}
        </div>
        {sources.length > 1 && (
          <Select value={sourceId ?? undefined} onValueChange={setSelected}>
            <SelectTrigger className="h-9 w-full bg-secondary lg:w-52" aria-label="Fichero de log">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sources.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando registros" />
          </div>
        ) : sourcesQuery.data?.remote && !usingSampleData ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Los registros solo están disponibles para el servidor donde está instalado el panel: se leen de su disco.
          </p>
        ) : sources.length === 0 ? (
          <div className="space-y-2 py-6 text-center text-sm text-muted-foreground">
            <p>
              No hay ficheros de log configurados. Plesk no los expone por su API: el panel los lee del disco, así que solo
              funciona si está instalado en el mismo servidor.
            </p>
            <p>
              Añádelos en <code className="font-mono">.env</code>, p. ej.{' '}
              <code className="font-mono text-foreground">LOG_FILES=nginx=/var/log/nginx/error.log,Plesk=/var/log/plesk/panel.log</code>
            </p>
          </div>
        ) : tailQuery.isError && !usingSampleData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No se pudo leer el registro: {tailQuery.error?.message}</p>
        ) : tail?.available === false ? (
          <Unavailable tail={tail} />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Tabs value={level} onValueChange={(v) => setLevel(v as LogLevelFilter)}>
                <TabsList className="bg-secondary">
                  {LEVEL_FILTERS.map((f) => (
                    <TabsTrigger
                      key={f.value}
                      value={f.value}
                      className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
                    >
                      {f.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar en el registro"
                  aria-label="Buscar en el registro"
                  className="h-9 bg-secondary pl-8"
                />
              </div>
            </div>
            {lines.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">El fichero está vacío (puede que se acabe de rotar).</p>
            ) : visible.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Ninguna línea coincide con el filtro.</p>
            ) : (
              <ol
                aria-label="Líneas del registro, la más reciente primero"
                className="max-h-96 overflow-auto rounded-md border border-border font-mono text-xs"
              >
                {visible.map((l, i) => (
                  <li
                    key={i}
                    title={LEVEL_NAMES[l.level]}
                    data-level={l.level}
                    className={cn('whitespace-pre-wrap break-all border-b border-l-2 border-b-border px-3 py-1.5 last:border-b-0', levelClass[l.level])}
                  >
                    {l.text}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
