import { useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, PackageCheck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useForceMockData, useWordPressStatus } from '@/api/queries';
import { formatRelative } from '@/lib/actionLog';
import { formatInstant } from '@/lib/metricsHistory';
import { cn } from '@/lib/utils';
import { TYPE_LABEL, hasUpdateData, sitesWithUpdates, staleSites, summarizeUpdates } from '@/lib/wordpress';
import type { WordPressSite, WordPressUpdate } from '@/types/domain';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Actualizaciones que se ven de cada web sin desplegar */
const PREVIEW = 4;

function UpdateRow({ update }: { update: WordPressUpdate }) {
  const inactive = update.status === 'inactive';
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
      <span className={cn('font-medium', inactive ? 'text-muted-foreground' : 'text-foreground')}>{update.name}</span>
      <span className="text-muted-foreground">
        {update.version ?? '?'} → <span className={cn(update.available && !inactive && 'text-foreground')}>{update.updateVersion ?? 'nueva'}</span>
      </span>
      <span className="text-muted-foreground">
        {update.type !== 'core' && TYPE_LABEL[update.type]}
        {inactive && ' · desactivado'}
      </span>
      {!update.available && <span className="text-warning">· exige un PHP o un WordPress más recientes</span>}
    </li>
  );
}

function SiteUpdates({ site }: { site: WordPressSite }) {
  const [expanded, setExpanded] = useState(false);
  const updates = site.updates ?? [];
  const shown = expanded ? updates : updates.slice(0, PREVIEW);
  return (
    <section aria-label={site.host} className="rounded-md border border-border bg-secondary/30 p-3">
      <h3 className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-foreground">
        <a href={site.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
          {site.host}
        </a>
        <span className="text-xs font-normal text-muted-foreground">{plural(updates.length, 'pendiente', 'pendientes')}</span>
      </h3>
      <ul className="space-y-1">
        {shown.map((u) => (
          <UpdateRow key={`${u.type}:${u.slug}`} update={u} />
        ))}
      </ul>
      {updates.length > PREVIEW && (
        <Button variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver ${updates.length - PREVIEW} más`}
        </Button>
      )}
    </section>
  );
}

/** Webs con un problema que hace que falten actualizaciones en la lista */
function SiteWarning({ title, sites, detail }: { title: string; sites: WordPressSite[]; detail: (s: WordPressSite) => string }) {
  if (sites.length === 0) return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 break-words">
        <p className="text-foreground">{title}</p>
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          {sites.map((s) => (
            <li key={s.id}>
              <span className="text-foreground">{s.host}</span>: {detail(s)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * WordPress, plugins y temas con versión nueva en cada WordPress del servidor. Sale de la misma revisión que las
 * vulnerabilidades (cada 12 h o con «Comprobar ahora» en /servidor), con lo que WordPress comprobó la última vez.
 */
export function UpdatesCard() {
  const forceMock = useForceMockData();
  const query = useWordPressStatus();
  const status = query.data;
  const now = query.dataUpdatedAt;
  const sites = status?.sites ?? null;
  const readAt = status?.updatesAt ?? status?.lastScanAt ?? null;
  const failed = sites?.filter((s) => !s.ok) ?? [];
  const stale = sites && readAt ? staleSites(sites, readAt) : [];
  // Con todas las webs ilegibles no hay actualizaciones que contar, pero sí un problema que enseñar
  const ready = !!sites && (hasUpdateData(sites) || (sites.length > 0 && failed.length === sites.length));
  // Si solo falló la base de fallos, las actualizaciones son recientes y no hace falta decirlo aquí
  const error = status?.error && status.error.at > (readAt ?? 0) ? status.error : null;
  const summary = ready ? summarizeUpdates(sites) : null;
  const listed = ready ? sitesWithUpdates(sites) : [];

  return (
    <Card className="bg-card border-border">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <PackageCheck className="h-4 w-4 text-muted-foreground" />
          Actualizaciones de WordPress
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {readAt ? (
            <>
              Revisado{' '}
              <time dateTime={new Date(readAt).toISOString()} title={formatInstant(readAt)}>
                {formatRelative(readAt, now)}
              </time>
              , con lo que cada WordPress comprobó por última vez
            </>
          ) : (
            'WordPress, plugins y temas con versión nueva en cada web'
          )}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {forceMock ? (
          <p className="text-muted-foreground">No disponible con datos de ejemplo.</p>
        ) : query.isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando actualizaciones" />
          </div>
        ) : query.isError || !status ? (
          <p className="text-destructive">No se pudo consultar: {query.error?.message}</p>
        ) : !status.configured ? (
          <p className="text-muted-foreground">
            Se revisa junto con las vulnerabilidades: hace falta <code className="text-foreground">WORDFENCE_API_KEY</code> en el{' '}
            <code className="text-foreground">.env</code> (lo explica la tarjeta de vulnerabilidades en Servidor).
          </p>
        ) : !summary ? (
          <p className="text-muted-foreground">
            {status.scanning
              ? 'Revisando los WordPress…'
              : error
                ? `La última revisión falló (${formatInstant(error.at)}): ${error.message}`
                : 'Aún no hay datos: aparecerán tras la próxima revisión. Puedes adelantarla con «Comprobar ahora» en Servidor.'}
          </p>
        ) : (
          <>
            {error && (
              <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                <span>
                  La última revisión falló ({formatInstant(error.at)}): {error.message}. Se muestra la anterior.
                </span>
              </p>
            )}
            {summary.sites === 0 ? null : summary.available + summary.blocked === 0 ? (
              <p className="flex items-center gap-2 text-foreground">
                {stale.length === 0 && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
                {stale.length === 0 ? 'Todo al día' : 'Nada pendiente que se sepa'} en {plural(summary.sites, 'web', 'webs')}.
              </p>
            ) : (
              <p className="text-foreground">
                {plural(summary.available, 'actualización', 'actualizaciones')} en {plural(summary.withUpdates, 'web', 'webs')}
                {summary.available > 0 && ` (${summary.active} en lo que está activo)`}
                {summary.blocked > 0 && `, y ${plural(summary.blocked, 'que exige', 'que exigen')} un PHP o un WordPress más recientes`}.
              </p>
            )}
            <SiteWarning
              title={`No se ${failed.length === 1 ? 'pudo leer 1 web' : `pudieron leer ${failed.length} webs`}: no se sabe qué tiene${failed.length === 1 ? '' : 'n'} pendiente.`}
              sites={failed}
              detail={(s) => s.error ?? 'error desconocido'}
            />
            <SiteWarning
              title="Webs que llevan más de dos días sin buscar actualizaciones: puede faltar alguna. Revisa si WP-Cron funciona."
              sites={stale}
              detail={(s) => (s.updatesCheckedAt ? `última búsqueda, ${formatInstant(s.updatesCheckedAt)}` : 'no consta ninguna búsqueda')}
            />
            {listed.length > 0 && (
              // Columnas según el ancho del widget: una en un tercio, varias a todo lo ancho
              <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
                {listed.map((site) => (
                  <SiteUpdates key={site.id} site={site} />
                ))}
              </div>
            )}
            <p className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
              Actualízalos en WP Toolkit o, los de pago, con su ZIP en
              <Link to="/servidor" className="inline-flex items-center gap-0.5 text-foreground underline-offset-2 hover:underline">
                Servidor
                <ArrowRight className="h-3 w-3" aria-hidden />
              </Link>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
