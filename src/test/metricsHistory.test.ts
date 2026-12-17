import { describe, it, expect } from 'vitest';
import { formatPercent, gapThreshold, summarize, withGaps } from '@/lib/metricsHistory';
import { mockMetricsHistory } from '@/data/mockData';
import type { MetricsSample } from '@/types/domain';

const MIN = 60 * 1000;
const s = (t: number, cpu: number | null, extra: Partial<MetricsSample> = {}): MetricsSample => ({ t, cpu, ram: 40, disk: 30, ...extra });

describe('withGaps', () => {
  it('inserta un punto vacío donde faltan muestras para cortar la línea', () => {
    const samples = [s(0, 10), s(5 * MIN, 11), s(60 * MIN, 12), s(65 * MIN, 13)];
    const out = withGaps(samples, gapThreshold('24h', 5 * MIN));
    expect(out).toHaveLength(5);
    expect(out[2]).toEqual({ t: 32.5 * MIN, cpu: null, cpuMax: null, ram: null, disk: null });
  });

  it('en 7 días el umbral es el del tramo de 30 min, no el del muestreo', () => {
    const samples = [s(0, 10), s(30 * MIN, 11), s(60 * MIN, 12)];
    expect(withGaps(samples, gapThreshold('7d', 5 * MIN))).toEqual(samples);
  });
});

describe('summarize', () => {
  it('último valor, media y máximo ignorando huecos', () => {
    expect(summarize([s(0, 10), s(1, null), s(2, 30), s(3, 20)], 'cpu')).toEqual({ latest: 20, avg: 20, max: 30 });
  });

  it('en tramos agregados el máximo de CPU es el pico, no la media', () => {
    expect(summarize([s(0, 10, { cpuMax: 80 }), s(1, 20, { cpuMax: 25 })], 'cpu').max).toBe(80);
    expect(summarize([s(0, 10, { ram: 50 }), s(1, 20, { ram: 70 })], 'ram')).toEqual({ latest: 70, avg: 60, max: 70 });
  });

  it('sin datos devuelve null', () => {
    expect(summarize([s(0, null, { disk: null })], 'disk')).toEqual({ latest: null, avg: null, max: null });
  });
});

describe('formatPercent', () => {
  it('usa coma decimal y N/D si no hay dato', () => {
    expect(formatPercent(12.5)).toBe('12,5 %');
    expect(formatPercent(40)).toBe('40 %');
    expect(formatPercent(null)).toBe('N/D');
  });
});

describe('mockMetricsHistory', () => {
  it('genera 24 h a 5 min y 7 días a 30 min, con valores en 0-100', () => {
    const now = Date.UTC(2026, 11, 17, 12);
    const day = mockMetricsHistory('24h', now).samples;
    const week = mockMetricsHistory('7d', now).samples;
    expect(day).toHaveLength(288);
    expect(day[1].t - day[0].t).toBe(5 * MIN);
    expect(week).toHaveLength(336);
    expect(week[1].t - week[0].t).toBe(30 * MIN);
    expect(week.every((x) => typeof x.cpuMax === 'number' && x.cpuMax >= (x.cpu ?? 0))).toBe(true);
    for (const x of [...day, ...week]) {
      for (const v of [x.cpu, x.ram, x.disk]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });
});
