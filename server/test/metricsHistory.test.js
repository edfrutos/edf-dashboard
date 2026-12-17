import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { MetricsSampler, RETENTION_MS, selectRange, toSample } from '../services/metricsHistory.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 17, 12);

const stats = (cpu, ram = 2, disk = 50) => ({
  metricsAvailable: true, cpuUsage: cpu, ramUsage: ram, ramTotal: 8, diskUsage: disk, diskTotal: 100,
});

let now;
let dir;
beforeEach(async () => {
  now = T0;
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'metrics-'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

function sampler(fetchStats, file = null) {
  return new MetricsSampler({ fetchStats, file, now: () => now });
}

describe('toSample', () => {
  it('guarda porcentajes con un decimal y null en lo que Plesk no informó', () => {
    expect(toSample(stats(12.34, 3, 40), T0)).toEqual({ t: T0, cpu: 12.3, ram: 37.5, disk: 40 });
    expect(toSample({ ...stats(5), ramTotal: null, diskUsage: null }, T0)).toEqual({ t: T0, cpu: 5, ram: null, disk: null });
  });

  it('sin métricas no hay muestra', () => {
    expect(toSample({ metricsAvailable: false }, T0)).toBeNull();
    expect(toSample({ metricsAvailable: true, cpuUsage: null, ramTotal: null, diskTotal: null }, T0)).toBeNull();
  });
});

describe('MetricsSampler', () => {
  it('reutiliza la consulta reciente y comparte la que está en curso', async () => {
    let resolve;
    const fetchStats = vi.fn(async () => stats(20)).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const s = sampler(fetchStats);
    const a = s.getStats({ maxAgeMs: MIN });
    const b = s.getStats({ maxAgeMs: MIN });
    resolve(stats(10));
    expect(await a).toBe(await b);
    expect(fetchStats).toHaveBeenCalledTimes(1);

    now += 30 * 1000;
    await s.getStats({ maxAgeMs: MIN });
    expect(fetchStats).toHaveBeenCalledTimes(1);
    now += MIN;
    await s.getStats({ maxAgeMs: MIN });
    expect(fetchStats).toHaveBeenCalledTimes(2);
  });

  it('no guarda dos muestras con menos de un minuto entre ellas y descarta lo anterior a 7 días', async () => {
    const s = sampler(async () => stats(10));
    await s.getStats();
    now += 20 * 1000;
    await s.getStats();
    expect(s.samples).toHaveLength(1);

    now += RETENTION_MS;
    await s.getStats();
    expect(s.samples.map((x) => x.t)).toEqual([now]);
  });

  it('un fallo de Plesk se propaga y no deja muestra', async () => {
    const s = sampler(async () => { throw new Error('ECONNREFUSED'); });
    await expect(s.getStats()).rejects.toThrow('ECONNREFUSED');
    expect(s.samples).toEqual([]);
  });

  it('persiste el histórico y lo recupera al arrancar, ignorando entradas corruptas o caducadas', async () => {
    const file = path.join(dir, 'sub', 'history.json');
    const s = sampler(async () => stats(10), file);
    await s.getStats();
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(saved).toEqual({ version: 1, samples: [{ t: T0, cpu: 10, ram: 25, disk: 50 }] });

    saved.samples.push({ t: 'x' }, { t: T0 - RETENTION_MS - HOUR, cpu: 1, ram: 1, disk: 1 }, { t: T0 - HOUR, cpu: 'mucho', ram: 1, disk: 1 });
    await fs.writeFile(file, JSON.stringify(saved));
    const restored = sampler(async () => stats(10), file);
    await restored.load();
    expect(restored.samples).toEqual([{ t: T0, cpu: 10, ram: 25, disk: 50 }]);
  });

  it('un JSON ilegible no impide arrancar', async () => {
    const file = path.join(dir, 'history.json');
    await fs.writeFile(file, '{roto');
    const s = sampler(async () => stats(10), file);
    await s.load();
    expect(s.samples).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });

  it('start() consulta al momento y luego cada intervalo; stop() lo detiene', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const fetchStats = vi.fn(async () => stats(10));
      const s = new MetricsSampler({ fetchStats, intervalMs: 5 * MIN, now: () => now });
      await s.start();
      await vi.waitFor(() => expect(s.latest && !s.inflight).toBe(true));
      expect(fetchStats).toHaveBeenCalledTimes(1);
      now += 5 * MIN;
      vi.advanceTimersByTime(5 * MIN);
      await vi.waitFor(() => expect(fetchStats).toHaveBeenCalledTimes(2));
      s.stop();
      vi.advanceTimersByTime(10 * MIN);
      expect(fetchStats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('selectRange', () => {
  const samples = Array.from({ length: 12 }, (_, i) => ({ t: T0 - (11 - i) * 5 * MIN, cpu: i * 10, ram: 50, disk: i < 6 ? null : 40 }));

  it('24h devuelve las muestras tal cual dentro de la ventana', () => {
    const old = { t: T0 - 25 * HOUR, cpu: 1, ram: 1, disk: 1 };
    expect(selectRange([old, ...samples], '24h', T0)).toEqual(samples);
  });

  it('7d agrega en tramos de 30 min: media, máximo de CPU y null si no hay datos', () => {
    const out = selectRange(samples, '7d', T0);
    // Tramos alineados a la media hora: 11:05-11:25, 11:30-11:55 y la muestra de las 12:00 sola
    expect(out.map((b) => b.t)).toEqual([T0 - HOUR, T0 - 30 * MIN, T0]);
    expect(out[0]).toEqual({ t: T0 - HOUR, cpu: 20, cpuMax: 40, ram: 50, disk: null });
    expect(out[1]).toEqual({ t: T0 - 30 * MIN, cpu: 75, cpuMax: 100, ram: 50, disk: 40 });
  });
});
