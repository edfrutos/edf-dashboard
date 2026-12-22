import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useForceMockData, useScanWordPress, useWordPressStatus } from '@/api/queries';
import { formatRelative } from '@/lib/actionLog';
import { formatInstant } from '@/lib/metricsHistory';
import { cn } from '@/lib/utils';
import { TYPE_LABEL, isSerious, ratingLabel, remediation, sortSites, summarize, worstRating } from '@/lib/wordpress';
import type { VulnRating, WordPressSite, WordPressVulnerableItem } from '@/types/domain';

const ratingClass = (rating: VulnRating | null) =>
  rating === 'Critical'
    ? 'border-destructive/40 bg-destructive/15 text-destructive'
    : rating === 'High'
      ? 'border-warning/40 bg-warning/15 text-warning'
      : 'border-border bg-secondary text-muted-foreground';

function RatingBadge({ rating, score }: { rating: VulnRating | null; score?: number | null }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-xs font-medium', ratingClass(rating))}>
      {ratingLabel(rating)}
      {typeof score === 'number' && ` ${String(score).replace('.', ',')}`}
    </span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Fallos que se ven sin desplegar */
const VULNS_PREVIEW = 3;

function VulnerableItem({ item }: { item: WordPressVulnerableItem }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? item.vulns : item.vulns.slice(0, VULNS_PREVIEW);
  const rating = worstRating(item);
  return (
    <li className="rounded-md border border-border bg-secondary/30 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <RatingBadge rating={rating} />
        <span className="font-medium text-foreground">
          {item.name} {item.version}
        </span>
        <span className="text-xs text-muted-foreground">
          {TYPE_LABEL[item.type]}
          {item.status === 'inactive' && ' · desactivado'}
        </span>
      </div>
      <p className={cn('mt-1 text-xs', isSerious(rating) ? 'text-foreground' : 'text-muted-foreground')}>{remediation(item)}</p>
      <ul className="mt-2 space-y-1" aria-label={`Fallos de ${item.name}`}>
        {shown.map((v) => (
          <li key={v.id} className="flex items-start gap-2 text-xs">
            <RatingBadge rating={v.rating} score={v.score} />
            <span className="min-w-0 break-words text-muted-foreground">
              {v.link ? (
                <a href={v.link} target="_blank" rel="noopener noreferrer" className="text-foreground underline-offset-2 hover:underline">
                  {v.title}
                  <ExternalLink className="ml-1 inline h-3 w-3" aria-hidden />
                </a>
              ) : (
                <span className="text-foreground">{v.title}</span>
              )}
              {v.cve && ` · ${v.cve}`}
            </span>
          </li>
        ))}
      </ul>
      {item.vulns.length > VULNS_PREVIEW && (
        <Button variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver ${item.vulns.length - VULNS_PREVIEW} más`}
        </Button>
      )}
    </li>
  );
}

function SiteSection({ site }: { site: WordPressSite }) {
  return (
    <section aria-label={site.host}>
      <h3 className="mb-2 flex flex-wrap items-baseline gap-x-2 font-medium text-foreground">
        <a href={site.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
          {site.host}
        </a>
        {site.name !== site.host && <span className="text-xs font-normal text-muted-foreground">{site.name}</span>}
        {site.version && <span className="text-xs font-normal text-muted-foreground">WordPress {site.version}</span>}
      </h3>
      {!site.ok ? (
        <p className="flex items-start gap-2 text-muted-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          No se pudieron leer sus plugins: {site.error}
        </p>
      ) : (
        <ul className="space-y-2">
          {site.items.map((item) => (
            <VulnerableItem key={`${item.type}:${item.slug}`} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Plugins, temas y versiones de WordPress con vulnerabilidades conocidas (WP Toolkit + Wordfence Intelligence) */
export function WordPressCard() {
  const forceMock = useForceMockData();
  const query = useWordPressStatus();
  const scan = useScanWordPress();
  const status = query.data;
  const scanning = !!status?.scanning || scan.isPending;
  // La hora de la última respuesta: «hace X» se recalcula al refrescar, sin leer el reloj al pintar
  const now = query.dataUpdatedAt;

  const onScan = () =>
    scan.mutate(undefined, {
      onSuccess: () => toast.success('Comprobando los WordPress', { description: 'Tarda un poco: WP Toolkit revisa cada instalación.' }),
      onError: (err) => toast.error('No se pudo comprobar', { description: err.message }),
    });

  const sites = status?.sites ?? null;
  const summary = sites ? summarize(sites) : null;
  const listed = sites ? sortSites(sites) : [];
  const showsCve = listed.some((s) => s.items.some((i) => i.vulns.some((v) => v.cve)));

  return (
    <Card className="bg-card border-border">
      <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4 w-4 text-muted-foreground" />
            Vulnerabilidades de WordPress
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {status?.lastScanAt ? (
              <>
                Comprobado{' '}
                <time dateTime={new Date(status.lastScanAt).toISOString()} title={formatInstant(status.lastScanAt)}>
                  {formatRelative(status.lastScanAt, now)}
                </time>
                {status.nextScanAt && ` · la siguiente, ${formatInstant(status.nextScanAt)}`}
              </>
            ) : (
              'WordPress, plugins y temas de cada web comparados con una base pública de fallos'
            )}
          </p>
        </div>
        {status?.configured && (
          <Button variant="outline" size="sm" className="gap-2" onClick={onScan} disabled={scanning}>
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {scanning ? 'Comprobando…' : 'Comprobar ahora'}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {forceMock ? (
          <p className="text-muted-foreground">No disponible con datos de ejemplo.</p>
        ) : query.isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando vulnerabilidades" />
          </div>
        ) : query.isError || !status ? (
          <p className="text-destructive">No se pudo consultar: {query.error?.message}</p>
        ) : !status.configured ? (
          <div className="space-y-2 text-muted-foreground">
            <p>
              Desactivado. Para activarlo, crea una clave gratuita en{' '}
              <a href="https://www.wordfence.com/account/integrations" target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-2">
                Wordfence Intelligence
              </a>{' '}
              (cuenta → Integrations), añádela al <code className="text-foreground">.env</code> del servidor como{' '}
              <code className="text-foreground">WORDFENCE_API_KEY</code> y reinicia el panel.
            </p>
            <p className="text-xs">
              El panel descarga la base completa y la compara en el propio servidor: a Wordfence no le llega qué webs ni qué plugins tienes.
            </p>
          </div>
        ) : (
          <>
            {status.error && (
              <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span>
                  La última comprobación falló ({formatInstant(status.error.at)}): {status.error.message}
                  {sites && '. Se muestra la anterior.'}
                </span>
              </p>
            )}
            {!sites || !summary ? (
              <p className="text-muted-foreground">
                {scanning
                  ? 'Comprobando por primera vez…'
                  : status.nextScanAt
                    ? `Primera comprobación: ${formatInstant(status.nextScanAt)}. Puedes adelantarla con «Comprobar ahora».`
                    : 'Todavía no se ha comprobado.'}
              </p>
            ) : (
              <>
                {summary.vulnerable === 0 ? (
                  <p className="flex items-center gap-2 text-foreground">
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    Sin vulnerabilidades conocidas en {plural(summary.sites - summary.failed, 'web', 'webs')} (
                    {plural(summary.checked, 'programa revisado', 'programas revisados')}).
                  </p>
                ) : (
                  <p className="text-foreground">
                    {plural(summary.vulnerable, 'programa vulnerable', 'programas vulnerables')} en{' '}
                    {plural(summary.sites, 'web', 'webs')}:{' '}
                    {(['Critical', 'High', 'Medium', 'Low'] as const)
                      .filter((r) => summary.byRating[r])
                      .map((r) => `${summary.byRating[r]} ${ratingLabel(r).toLowerCase()}`)
                      .join(', ')}
                    . Los de gravedad crítica o alta también se avisan por Telegram y correo, si están configurados.
                  </p>
                )}
                {sites.length === 0 && <p className="text-muted-foreground">WP Toolkit no tiene ninguna instalación de WordPress en este servidor.</p>}
                {listed.map((site) => (
                  <SiteSection key={site.id} site={site} />
                ))}
              </>
            )}
            <p className="text-xs text-muted-foreground">
              Datos de vulnerabilidades:{' '}
              <a href="https://www.wordfence.com/threat-intel/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                Wordfence Intelligence
              </a>
              , © Defiant Inc.{showsCve && ' CVE® © The MITRE Corporation.'}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
