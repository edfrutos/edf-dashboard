import { useDeferredValue, useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Puzzle, RefreshCw, Search, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ApiError } from '@/api/client';
import { useForceMockData, usePluginSearch, usePluginsStatus, useRefreshPlugins, useUpdatePlugin, useUploadPlugin } from '@/api/queries';
import { formatRelative } from '@/lib/actionLog';
import { formatInstant } from '@/lib/metricsHistory';
import { cn } from '@/lib/utils';
import type { PluginJob, PluginJobState, PluginMatch, PluginType } from '@/types/domain';

const STATUS_LABEL: Record<string, string> = {
  active: 'activo',
  'active-network': 'activo en la red',
  inactive: 'desactivado',
  'must-use': 'obligatorio',
  dropin: 'drop-in',
  parent: 'tema padre del activo',
};
const pluginStatusLabel = (status: string | null) => (status ? (STATUS_LABEL[status] ?? status) : '—');
const isActive = (status: string | null) => !!status && (status.startsWith('active') || status === 'parent');
const noun = (type: PluginType | undefined) => (type === 'theme' ? 'tema' : 'plugin');

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('es-ES')} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;

const JOB_ICON: Record<PluginJobState, React.ReactNode> = {
  pending: <span className="inline-block h-4 w-4 rounded-full border border-border" aria-label="Pendiente" />,
  running: <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="En marcha" />,
  ok: <CheckCircle2 className="h-4 w-4 text-success" aria-label="Correcto" />,
  warning: <AlertTriangle className="h-4 w-4 text-warning" aria-label="Revisar" />,
  error: <XCircle className="h-4 w-4 text-destructive" aria-label="Error" />,
};

/** Progreso o resultado de la última actualización */
function JobPanel({ job }: { job: PluginJob }) {
  const done = job.sites.filter((s) => s.state === 'ok').length;
  return (
    <section aria-label="Última actualización" className="rounded-md border border-border bg-secondary/30 p-3">
      <h3 className="font-medium text-foreground">
        {job.finishedAt ? 'Última actualización' : 'Actualizando'}: {job.type === 'theme' && 'tema '}
        {job.slug}{' '}
        <span className="text-xs font-normal text-muted-foreground">
          con {job.zipName}
          {job.finishedAt ? ` · ${formatInstant(job.finishedAt)} · ${done} de ${job.sites.length} correctas` : ''}
        </span>
      </h3>
      <ul className="mt-2 space-y-1.5">
        {job.sites.map((s) => (
          <li key={s.id} className="flex items-start gap-2 text-xs">
            <span className="mt-0.5 shrink-0">{JOB_ICON[s.state]}</span>
            <span className="min-w-0 break-words">
              <span className="text-foreground">{s.host}</span>{' '}
              <span className="text-muted-foreground">
                {s.before ?? '?'}
                {s.after && ` → ${s.after}`}
                {s.statusAfter && ` · ${pluginStatusLabel(s.statusAfter)}`}
                {s.http && ` · HTTP ${s.http}`}
              </span>
              {s.message && (
                <span className={cn('block', s.state === 'error' ? 'text-destructive' : s.state === 'ok' ? 'text-muted-foreground' : 'text-warning')}>{s.message}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Subir un ZIP y actualizar el plugin o tema en las webs elegidas */
function UpdateDialog({ plugin, maxZipBytes, onClose }: { plugin: PluginMatch; maxZipBytes: number; onClose: () => void }) {
  const ids = useId();
  const upload = useUploadPlugin();
  const update = useUpdatePlugin();
  const [file, setFile] = useState<File | null>(null);
  const [selected, setSelected] = useState(() => new Set(plugin.sites.map((s) => s.id)));
  const [activate, setActivate] = useState<'all' | 'keep'>('all');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const busy = upload.isPending || update.isPending;
  const theme = plugin.type === 'theme';
  const what = noun(plugin.type);
  // Instalado con una carpeta de más («divi-mega-menu/divi-mega-menu»): el ZIP trae solo la de fuera
  const folder = plugin.slug.split('/')[0];
  const nested = folder !== plugin.slug;
  const wasActive = plugin.sites.some((s) => s.status?.startsWith('active'));

  const fileProblem = !file
    ? null
    : !file.name.toLowerCase().endsWith('.zip')
      ? 'Tiene que ser un fichero .zip'
      : file.size > maxZipBytes
        ? `Pesa ${formatSize(file.size)}: el máximo es ${formatSize(maxZipBytes)}`
        : null;
  const ready = !!file && !fileProblem && selected.size > 0 && confirm === plugin.slug && !busy;

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !file) return;
    setError(null);
    try {
      const up = await upload.mutateAsync(file);
      if (!up.folders.includes(folder)) {
        setError(`Dentro del ZIP no está la carpeta «${folder}» (contiene: ${up.folders.join(', ')}). WordPress lo instalaría como otro ${what}.`);
        return;
      }
      const job = await update.mutateAsync({
        type: plugin.type,
        uploadId: up.id,
        slug: plugin.slug,
        siteIds: [...selected],
        activate: theme ? 'keep' : activate,
        confirm,
      });
      toast.success(`Actualizando ${plugin.slug}`, { description: `En ${job.sites.length} ${job.sites.length === 1 ? 'web' : 'webs'}. El progreso sale en la tarjeta.` });
      onClose();
    } catch (err) {
      // Un 413 sin mensaje nuestro viene del nginx de delante (client_max_body_size)
      if (err instanceof ApiError && err.status === 413 && !err.message.includes('ZIP')) {
        setError('nginx ha rechazado el fichero por tamaño: añade «client_max_body_size 100m;» a su configuración (docs/actualizar-plugins.md).');
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Actualizar {theme && 'el tema '}
            {plugin.title}
          </DialogTitle>
          <DialogDescription>
            Se instala el ZIP encima del {what} que hay (<code>wp {plugin.type} install --force</code>): sustituye sus ficheros y conserva su configuración.
            {theme && ' No se activa ni se desactiva en ninguna web, y si usan un tema hijo, el hijo no se toca.'} Haz antes una copia de esas webs en WP Toolkit.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <label htmlFor={`${ids}-file`} className="font-medium text-foreground">
              ZIP del {what}
            </label>
            <Input
              id={`${ids}-file`}
              type="file"
              accept=".zip,application/zip"
              disabled={busy}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="cursor-pointer file:mr-3 file:text-foreground"
            />
            <p className={cn('text-xs', fileProblem ? 'text-destructive' : 'text-muted-foreground')}>
              {fileProblem ?? (file ? `${file.name} · ${formatSize(file.size)}` : `La versión nueva, descargada de tu cuenta del fabricante. Dentro, la carpeta «${folder}».`)}
            </p>
          </div>

          {nested && (
            <div role="note" aria-label="Carpeta doble" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <p>
                Este plugin está instalado con una carpeta de más (<code>plugins/{plugin.slug}/</code>), seguramente por un ZIP subido a mano. Al actualizar se corrige:
                quedará en <code>plugins/{folder}/</code> y pasará a llamarse <code>{folder}</code>.
                {wasActive &&
                  (activate === 'keep'
                    ? ' WordPress lo ve como otro plugin, así que el panel lo vuelve a activar donde estaba activo.'
                    : ' Con «Activarlo en todas» quedará activo en todas las webs elegidas.')}{' '}
                Su configuración se conserva.
              </p>
            </div>
          )}

          <fieldset className="space-y-1.5" disabled={busy}>
            <legend className="mb-1 font-medium text-foreground">Webs</legend>
            {plugin.sites.map((s) => (
              <label key={s.id} className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                <span className="text-foreground">{s.host}</span>
                <span className="text-xs text-muted-foreground">
                  {s.version ?? '?'} · {pluginStatusLabel(s.status)}
                </span>
              </label>
            ))}
          </fieldset>

          {!theme && (
            <fieldset className="space-y-1.5" disabled={busy}>
              <legend className="mb-1 font-medium text-foreground">Activación</legend>
              <label className="flex items-start gap-2">
                <input type="radio" name={`${ids}-activate`} className="mt-0.5 h-4 w-4 accent-primary" checked={activate === 'all'} onChange={() => setActivate('all')} />
                <span>
                  Activarlo en todas
                  <span className="block text-xs text-muted-foreground">En una red multisitio, en toda la red.</span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="radio" name={`${ids}-activate`} className="mt-0.5 h-4 w-4 accent-primary" checked={activate === 'keep'} onChange={() => setActivate('keep')} />
                <span>
                  Respetar el estado de cada web
                  <span className="block text-xs text-muted-foreground">El desactivado sigue desactivado, ya con la versión nueva.</span>
                </span>
              </label>
            </fieldset>
          )}

          <div className="space-y-1.5">
            <label htmlFor={`${ids}-confirm`} className="font-medium text-foreground">
              Para confirmar, escribe <code className="rounded bg-secondary px-1">{plugin.slug}</code>
            </label>
            <Input id={`${ids}-confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />
          </div>

          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-foreground">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!ready} className="gap-2">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {upload.isPending ? 'Subiendo…' : update.isPending ? 'Empezando…' : `Actualizar en ${selected.size} ${selected.size === 1 ? 'web' : 'webs'}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Buscar en qué webs está un plugin o tema y actualizarlo en todas con un ZIP (lo de scripts/wp-plugin-update.sh) */
export function PluginsCard() {
  const forceMock = useForceMockData();
  const query = usePluginsStatus();
  const refresh = useRefreshPlugins();
  const status = query.data;
  const [input, setInput] = useState('');
  const term = useDeferredValue(input);
  const search = usePluginSearch(term, status?.inventoryAt);
  const [editing, setEditing] = useState<PluginMatch | null>(null);
  const now = query.dataUpdatedAt;
  const refreshing = !!status?.refreshing || refresh.isPending;
  const jobRunning = !!status?.job && !status.job.finishedAt;

  const onRefresh = () =>
    refresh.mutate(undefined, {
      onSuccess: () => toast.success('Leyendo los plugins y temas de cada web', { description: 'Tarda un poco: WP Toolkit revisa cada instalación.' }),
      onError: (err) => toast.error('No se pudo actualizar la lista', { description: err.message }),
    });

  const results = search.data?.results ?? [];
  const failed = search.data?.failed ?? [];
  const canUpdate = !!status && !status.uploadProblem && !jobRunning;

  return (
    <Card className="bg-card border-border">
      <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Puzzle className="h-4 w-4 text-muted-foreground" />
            Plugins y temas de WordPress
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {status?.inventoryAt ? (
              <>
                Lista de {status.sites} {status.sites === 1 ? 'web' : 'webs'} leída{' '}
                <time dateTime={new Date(status.inventoryAt).toISOString()} title={formatInstant(status.inventoryAt)}>
                  {formatRelative(status.inventoryAt, now)}
                </time>
              </>
            ) : (
              'Busca en qué webs está un plugin o tema y actualízalo en todas con su ZIP'
            )}
          </p>
        </div>
        {status && (
          <Button variant="outline" size="sm" className="gap-2" onClick={onRefresh} disabled={refreshing || jobRunning}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {refreshing ? 'Leyendo…' : 'Actualizar lista'}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {forceMock ? (
          <p className="text-muted-foreground">No disponible con datos de ejemplo.</p>
        ) : query.isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando plugins" />
          </div>
        ) : query.isError || !status ? (
          <p className="text-destructive">No se pudo consultar: {query.error?.message}</p>
        ) : (
          <>
            {status.job && <JobPanel job={status.job} />}
            {status.refreshError && (
              <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span>
                  No se pudo leer la lista ({formatInstant(status.refreshError.at)}): {status.refreshError.message}
                  {status.inventoryAt && '. Se usa la anterior.'}
                </span>
              </p>
            )}
            {!status.inventoryAt ? (
              <p className="text-muted-foreground">
                {refreshing
                  ? 'Leyendo los plugins y temas de cada web por primera vez…'
                  : 'Todavía no se han leído los plugins y temas de las webs. Se leen en cada comprobación de vulnerabilidades, o ahora con «Actualizar lista».'}
              </p>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Plugin o tema a buscar, p. ej. rocket o Divi"
                    aria-label="Plugin o tema a buscar"
                    className="pl-9"
                  />
                </div>
                {term.trim().length < 2 ? null : search.isError ? (
                  <p className="text-destructive">No se pudo buscar: {search.error.message}</p>
                ) : search.isLoading ? (
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" aria-label="Buscando" />
                ) : results.length === 0 ? (
                  <p className="text-muted-foreground">Ninguna web tiene un plugin o tema que coincida con «{term.trim()}».</p>
                ) : (
                  <ul className="space-y-3">
                    {results.map((plugin) => (
                      <li key={`${plugin.type}:${plugin.slug}`} className="rounded-md border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-medium text-foreground">
                            {plugin.title} <span className="text-xs font-normal text-muted-foreground">({plugin.slug})</span>
                            {plugin.type === 'theme' && (
                              <span className="ml-2 rounded border border-border px-1.5 py-0.5 align-middle text-[10px] font-normal uppercase tracking-wide text-muted-foreground">Tema</span>
                            )}
                          </h3>
                          <Button size="sm" variant="secondary" className="gap-2" disabled={!canUpdate} onClick={() => setEditing(plugin)}>
                            <Upload className="h-4 w-4" />
                            Actualizar con un ZIP…
                          </Button>
                        </div>
                        <ul className="mt-2 space-y-1" aria-label={`Webs con ${plugin.title}`}>
                          {plugin.sites.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 text-xs">
                              <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-foreground underline-offset-2 hover:underline">
                                {s.host}
                              </a>
                              <span className="tabular-nums text-muted-foreground">{s.version ?? '?'}</span>
                              <span className={cn(isActive(s.status) ? 'text-success' : 'text-muted-foreground')}>{pluginStatusLabel(s.status)}</span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
                {failed.length > 0 && term.trim().length >= 2 && (
                  <p className="flex items-start gap-2 text-xs text-muted-foreground">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                    No se pudieron leer los plugins y temas de {failed.join(', ')}.
                  </p>
                )}
                {status.uploadProblem && (
                  <p className="text-xs text-muted-foreground">
                    <span className="text-foreground">Actualizar desde aquí no está disponible:</span> {status.uploadProblem}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </CardContent>
      {editing && status && <UpdateDialog plugin={editing} maxZipBytes={status.maxZipBytes} onClose={() => setEditing(null)} />}
    </Card>
  );
}
