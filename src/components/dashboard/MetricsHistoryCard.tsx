import { useId, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { History, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useForceMockData, useServerHistory } from '@/api/queries';
import { mockMetricsHistory } from '@/data/mockData';
import type { MetricsRange, MetricsSample } from '@/types/domain';
import {
  RANGE_SPAN_MS,
  formatInstant,
  formatPercent,
  formatTick,
  gapThreshold,
  summarize,
  withGaps,
  type MetricKey,
} from '@/lib/metricsHistory';

const METRICS: { key: MetricKey; label: string }[] = [
  { key: 'cpu', label: 'CPU' },
  { key: 'ram', label: 'RAM' },
  { key: 'disk', label: 'Disco' },
];

const RANGES: { value: MetricsRange; label: string }[] = [
  { value: '24h', label: '24 horas' },
  { value: '7d', label: '7 días' },
];

/** Una sola serie por gráfica, todas en la misma escala 0-100 %: sin leyenda ni dos ejes */
const SERIES_COLOR = 'hsl(var(--primary))';

interface MetricChartProps {
  metric: (typeof METRICS)[number];
  data: MetricsSample[];
  range: MetricsRange;
  domain: [number, number];
}

function MetricChart({ metric, data, range, domain }: MetricChartProps) {
  const gradientId = `fill-${metric.key}-${useId().replace(/:/g, '')}`;
  const summary = summarize(data, metric.key);
  const config: ChartConfig = { [metric.key]: { label: metric.label, color: SERIES_COLOR } };
  const showPeak = metric.key === 'cpu' && range === '7d';

  return (
    <section aria-label={`Histórico de ${metric.label}`}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-foreground">{metric.label}</h3>
        <p className="font-mono text-xs text-muted-foreground">
          Actual <span className="text-foreground">{formatPercent(summary.latest)}</span>
          {' · '}Media {formatPercent(summary.avg)}
          {' · '}Máx {formatPercent(summary.max)}
        </p>
      </div>
      <ChartContainer config={config} className="aspect-auto h-28 w-full">
        <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} accessibilityLayer>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={`var(--color-${metric.key})`} stopOpacity={0.35} />
              <stop offset="100%" stopColor={`var(--color-${metric.key})`} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={domain}
            tickFormatter={(t: number) => formatTick(t, range)}
            tickLine={false}
            axisLine={false}
            minTickGap={40}
          />
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v: number) => `${v}%`} tickLine={false} axisLine={false} width={44} />
          <ChartTooltip
            cursor
            content={
              <ChartTooltipContent
                indicator="dot"
                labelFormatter={(_, payload) => {
                  const t = payload?.[0]?.payload?.t;
                  return typeof t === 'number' ? formatInstant(t) : '';
                }}
                formatter={(value, _name, item) => {
                  const peak = (item.payload as MetricsSample).cpuMax;
                  return (
                    <span className="flex w-full justify-between gap-3">
                      <span className="text-muted-foreground">{showPeak ? `${metric.label} media` : metric.label}</span>
                      <span className="font-mono font-medium text-foreground">
                        {formatPercent(value as number)}
                        {showPeak && typeof peak === 'number' && <span className="text-muted-foreground"> (pico {formatPercent(peak)})</span>}
                      </span>
                    </span>
                  );
                }}
              />
            }
          />
          <Area
            dataKey={metric.key}
            type="monotone"
            stroke={`var(--color-${metric.key})`}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            connectNulls={false}
            isAnimationActive={false}
            activeDot={{ r: 4 }}
          />
        </AreaChart>
      </ChartContainer>
    </section>
  );
}

function HistoryTable({ samples }: { samples: MetricsSample[] }) {
  const rows = [...samples].reverse();
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Ver los datos en una tabla</summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead>Fecha</TableHead>
              <TableHead className="text-right">CPU</TableHead>
              <TableHead className="text-right">RAM</TableHead>
              <TableHead className="text-right">Disco</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => (
              <TableRow key={s.t} className="border-border font-mono text-xs">
                <TableCell>{formatInstant(s.t)}</TableCell>
                <TableCell className="text-right">{formatPercent(s.cpu)}</TableCell>
                <TableCell className="text-right">{formatPercent(s.ram)}</TableCell>
                <TableCell className="text-right">{formatPercent(s.disk)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </details>
  );
}

/** Histórico de CPU, RAM y disco que guarda el backend (Plesk no lo conserva) */
export function MetricsHistoryCard() {
  const [range, setRange] = useState<MetricsRange>('24h');
  const forceMock = useForceMockData();
  const { data, isLoading, isError, dataUpdatedAt } = useServerHistory(range);
  const usingSampleData = forceMock || isError;
  const [sampleNow] = useState(() => Date.now());

  // El "ahora" del eje es el momento en que llegaron los datos: la ventana avanza con cada refresco
  const now = usingSampleData ? sampleNow : dataUpdatedAt;
  const history = useMemo(
    () => (usingSampleData ? mockMetricsHistory(range, sampleNow) : data),
    [usingSampleData, range, data, sampleNow],
  );
  const domain: [number, number] = [now - RANGE_SPAN_MS[range], now];
  // Respuesta inesperada (p. ej. un proxy intermedio): se trata como histórico vacío
  const rawSamples = useMemo(() => (Array.isArray(history?.samples) ? history.samples : []), [history]);
  const samples = useMemo(
    () => withGaps(rawSamples, gapThreshold(range, history?.intervalMs ?? 5 * 60 * 1000)),
    [rawSamples, history?.intervalMs, range],
  );
  const realSamples = rawSamples.length;
  const intervalMin = Math.round((history?.intervalMs ?? 300000) / 60000);

  return (
    <Card className="bg-card border-border">
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-muted-foreground" />
            Histórico
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {usingSampleData
              ? 'Datos de ejemplo (API no disponible)'
              : `Uso en %, una muestra cada ${intervalMin} min${range === '7d' ? ' (media de cada media hora)' : ''}`}
          </p>
        </div>
        <Tabs value={range} onValueChange={(v) => setRange(v as MetricsRange)}>
          <TabsList className="bg-secondary">
            {RANGES.map((r) => (
              <TabsTrigger key={r.value} value={r.value} className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                {r.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent>
        {isLoading && !usingSampleData ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando histórico" />
          </div>
        ) : !history?.sampling && realSamples === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin histórico: el servidor necesita <code className="font-mono">PLESK_USER</code> y{' '}
            <code className="font-mono">PLESK_PASSWORD</code> para leer las métricas de Plesk y guardarlas.
          </p>
        ) : realSamples < 2 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Recopilando datos: se guarda una muestra cada {intervalMin} min. La gráfica aparecerá en unos minutos.
          </p>
        ) : (
          <div className="space-y-4">
            {METRICS.map((m) => (
              <MetricChart key={m.key} metric={m} data={samples} range={range} domain={domain} />
            ))}
            <HistoryTable samples={rawSamples} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
