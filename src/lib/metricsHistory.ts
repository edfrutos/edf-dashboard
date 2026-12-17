import type { MetricsRange, MetricsSample } from '@/types/domain';

export type MetricKey = 'cpu' | 'ram' | 'disk';

export const RANGE_SPAN_MS: Record<MetricsRange, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
};

/** Separación entre puntos que se considera un hueco (servidor caído, dashboard parado…) */
export function gapThreshold(range: MetricsRange, intervalMs: number): number {
  // En 7 días el backend agrega en tramos de 30 min
  const step = range === '7d' ? 30 * 60 * 1000 : intervalMs;
  return step * 2.5;
}

/**
 * Inserta un punto vacío en cada hueco para que la línea se corte en lugar de unir
 * con una recta dos momentos sin datos entre medias.
 */
export function withGaps(samples: MetricsSample[], maxGapMs: number): MetricsSample[] {
  const out: MetricsSample[] = [];
  samples.forEach((s, i) => {
    const prev = samples[i - 1];
    if (prev && s.t - prev.t > maxGapMs) {
      out.push({ t: prev.t + Math.round((s.t - prev.t) / 2), cpu: null, cpuMax: null, ram: null, disk: null });
    }
    out.push(s);
  });
  return out;
}

export interface MetricSummary {
  latest: number | null;
  avg: number | null;
  max: number | null;
}

/** Último valor, media y máximo del periodo (en 7 días el máximo de CPU usa el pico de cada tramo) */
export function summarize(samples: MetricsSample[], key: MetricKey): MetricSummary {
  const values = samples.map((s) => s[key]).filter((v): v is number => typeof v === 'number');
  if (!values.length) return { latest: null, avg: null, max: null };
  const peaks =
    key === 'cpu' ? samples.map((s) => s.cpuMax ?? s.cpu).filter((v): v is number => typeof v === 'number') : values;
  return {
    latest: values[values.length - 1],
    avg: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10,
    max: Math.max(...peaks),
  };
}

export function formatPercent(value: number | null | undefined): string {
  return typeof value === 'number' ? `${value.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %` : 'N/D';
}

/** Etiqueta del eje X: hora en 24 h; día y hora en 7 días */
export function formatTick(t: number, range: MetricsRange): string {
  const d = new Date(t);
  return range === '24h'
    ? d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' });
}

/** Fecha completa para el tooltip y la tabla */
export function formatInstant(t: number): string {
  return new Date(t).toLocaleString('es-ES', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
