/**
 * Muestreador de métricas del servidor: Plesk no guarda histórico de CPU, RAM ni disco.
 *
 * - Consulta Plesk cada INTERVAL_MS aunque nadie tenga el panel abierto y guarda una muestra.
 * - /api/server reutiliza la última consulta si es reciente: la carga sobre Plesk es la de un
 *   solo navegador abierto, haya los que haya (Fail2Ban o Imunify360 bloquean IPs que preguntan
 *   demasiado).
 * - El histórico se guarda en un JSON (data/ está excluido de git) y sobrevive a los reinicios.
 */
import fs from 'fs/promises';
import path from 'path';

export const INTERVAL_MS = 5 * 60 * 1000;
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** Dos consultas seguidas (p. ej. el muestreo y el navegador) no generan dos muestras */
const MIN_SAMPLE_GAP_MS = 60 * 1000;

export const DEFAULT_HISTORY_FILE = path.resolve(import.meta.dirname, '../../data/metrics-history.json');

const pct = (used, total) =>
  typeof used === 'number' && typeof total === 'number' && Number.isFinite(used) && total > 0
    ? Math.round(Math.min(100, Math.max(0, (used / total) * 100)) * 10) / 10
    : null;

/** Muestra compacta a partir de las métricas ya normalizadas de /api/server */
export function toSample(metrics, t) {
  if (!metrics?.metricsAvailable) return null;
  const cpu = typeof metrics.cpuUsage === 'number' ? Math.round(metrics.cpuUsage * 10) / 10 : null;
  const ram = pct(metrics.ramUsage, metrics.ramTotal);
  const disk = pct(metrics.diskUsage, metrics.diskTotal);
  if (cpu === null && ram === null && disk === null) return null;
  return { t, cpu, ram, disk };
}

const RANGES = {
  '24h': { span: 24 * 60 * 60 * 1000, bucket: 0 },
  '7d': { span: RETENTION_MS, bucket: 30 * 60 * 1000 },
};
export const HISTORY_RANGES = Object.keys(RANGES);

const avg = (values) => {
  const v = values.filter((x) => x !== null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
};

/**
 * Muestras del rango pedido. En 7 días se agregan en tramos de 30 min (media; la CPU también
 * guarda el máximo del tramo para no esconder picos).
 */
export function selectRange(samples, range, now) {
  const { span, bucket } = RANGES[range];
  const recent = samples.filter((s) => s.t > now - span && s.t <= now);
  if (!bucket) return recent;
  const groups = new Map();
  for (const s of recent) {
    const key = Math.floor(s.t / bucket) * bucket;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return [...groups.entries()].map(([t, g]) => {
    const cpuValues = g.map((s) => s.cpu).filter((x) => x !== null);
    return {
      t,
      cpu: avg(g.map((s) => s.cpu)),
      cpuMax: cpuValues.length ? Math.max(...cpuValues) : null,
      ram: avg(g.map((s) => s.ram)),
      disk: avg(g.map((s) => s.disk)),
    };
  });
}

export class MetricsSampler {
  /**
   * @param {object} opts
   * @param {() => Promise<object>} opts.fetchStats consulta Plesk y devuelve las estadísticas del dashboard
   * @param {string|null} [opts.file] JSON donde persistir; null = solo en memoria
   */
  constructor({ fetchStats, file = null, intervalMs = INTERVAL_MS, retentionMs = RETENTION_MS, now = () => Date.now() }) {
    this.fetchStats = fetchStats;
    this.file = file;
    this.intervalMs = intervalMs;
    this.retentionMs = retentionMs;
    this.now = now;
    this.listeners = new Set();
    this.reset();
  }

  /**
   * Escucha el resultado de cada muestreo periódico (no de las consultas del navegador):
   * { ok: true, stats, at } o { ok: false, error, at }. Devuelve la función para dejar de escuchar.
   */
  onTick(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emitTick(result) {
    for (const listener of this.listeners) {
      try {
        listener(result);
      } catch (err) {
        console.error('[metrics] Error en un oyente del muestreo:', err.message);
      }
    }
  }

  reset() {
    this.stop();
    this.samples = [];
    this.latest = null; // { at, stats }
    this.inflight = null;
    this.writing = Promise.resolve();
  }

  /**
   * Estadísticas actuales: reutiliza la última consulta si tiene menos de maxAgeMs;
   * si hay una en curso, espera a esa en lugar de lanzar otra.
   */
  async getStats({ maxAgeMs = 0 } = {}) {
    if (this.latest && this.now() - this.latest.at < maxAgeMs) return this.latest.stats;
    if (!this.inflight) {
      this.inflight = (async () => {
        try {
          const stats = await this.fetchStats();
          const at = this.now();
          this.latest = { at, stats };
          await this.record(toSample(stats, at));
          return stats;
        } finally {
          this.inflight = null;
        }
      })();
    }
    return this.inflight;
  }

  async record(sample) {
    if (!sample) return;
    const last = this.samples.at(-1);
    if (last && sample.t - last.t < MIN_SAMPLE_GAP_MS) return;
    this.samples.push(sample);
    this.prune();
    await this.save();
  }

  prune() {
    const cutoff = this.now() - this.retentionMs;
    const first = this.samples.findIndex((s) => s.t > cutoff);
    this.samples = first === -1 ? [] : this.samples.slice(first);
  }

  history(range) {
    return selectRange(this.samples, range, this.now());
  }

  async load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      const valid = (Array.isArray(data?.samples) ? data.samples : []).filter(
        (s) => s && Number.isFinite(s.t) && ['cpu', 'ram', 'disk'].every((k) => s[k] === null || Number.isFinite(s[k])),
      );
      this.samples = valid.sort((a, b) => a.t - b.t);
      this.prune();
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[metrics] No se pudo leer el histórico:', err.message);
    }
  }

  /** Escritura atómica (temporal + rename) y en serie, para no dejar el JSON a medias */
  save() {
    if (!this.file) return Promise.resolve();
    const content = JSON.stringify({ version: 1, samples: this.samples });
    this.writing = this.writing.then(async () => {
      try {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        await fs.writeFile(tmp, content);
        await fs.rename(tmp, this.file);
      } catch (err) {
        console.error('[metrics] No se pudo guardar el histórico:', err.message);
      }
    });
    return this.writing;
  }

  /** Carga el histórico y consulta Plesk ahora y cada intervalo (si el navegador ya consultó hace poco, no repite) */
  async start() {
    await this.load();
    const tick = () =>
      this.getStats({ maxAgeMs: this.intervalMs * 0.8 }).then(
        (stats) => this.emitTick({ ok: true, stats, at: this.now() }),
        (err) => {
          console.error('[metrics] Muestreo fallido:', err.message);
          this.emitTick({ ok: false, error: err, at: this.now() });
        },
      );
    tick();
    this.timer = setInterval(tick, this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
