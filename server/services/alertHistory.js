/**
 * Historial de los mensajes enviados por los canales de aviso (y de los que fallaron). Guarda los
 * últimos HISTORY_LIMIT en disco, así que sobrevive a los reinicios, y deja cada uno en el log.
 */
import fs from 'fs/promises';
import path from 'path';

export const DEFAULT_ALERTS_HISTORY_FILE = path.resolve(import.meta.dirname, '../../data/alerts-history.json');
export const HISTORY_LIMIT = 50;

const CHANNEL_LABEL = { telegram: 'Telegram', email: 'correo' };
/** Un mensaje por línea de log: un detalle con saltos de línea no puede fingir otras entradas */
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();
const allFailed = (entry) => entry.results.every((r) => !r.ok);

const isEntry = (e) =>
  Number.isFinite(e?.at) && Array.isArray(e.lines) && Array.isArray(e.results) && e.results.every((r) => typeof r?.channel === 'string');

export class AlertHistory {
  constructor({ file = null } = {}) {
    this.file = file;
    this.entries = []; // del más reciente al más antiguo
    this.writing = Promise.resolve();
  }

  /**
   * @param {{ at: number, kind: 'alert'|'test', host?: string, lines: string[], results: Array<{channel, ok, error?}> }} message
   */
  add({ at, kind, host = null, lines, results }) {
    const entry = { at, kind, host, lines: lines.map(oneLine), results, attempts: 1 };
    const summary = entry.lines.join(' | ');
    for (const r of results) {
      const label = CHANNEL_LABEL[r.channel] ?? r.channel;
      if (r.ok) console.log(`[alerts] Enviado por ${label}${host ? ` (${oneLine(host)})` : ''}: ${summary}`);
      else console.error(`[alerts] Fallo al enviar por ${label} (${oneLine(r.error)}): ${summary}`);
    }
    // Sin red se reintenta cada 5 min: los reintentos del mismo aviso no deben vaciar el historial
    // (con varios servidores se intercalan: se busca entre los fallidos desde el último que llegó)
    for (const [i, prev] of this.entries.entries()) {
      if (!allFailed(prev)) break;
      if (prev.kind !== kind || prev.host !== host || prev.lines.join('\n') !== entry.lines.join('\n')) continue;
      entry.attempts = prev.attempts + 1;
      this.entries.splice(i, 1);
      break;
    }
    this.entries = [entry, ...this.entries].slice(0, HISTORY_LIMIT);
    return this.save();
  }

  list() {
    return this.entries;
  }

  async load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      this.entries = (Array.isArray(data?.entries) ? data.entries : [])
        .filter(isEntry)
        .slice(0, HISTORY_LIMIT)
        .map((e) => ({
          at: e.at,
          kind: e.kind === 'test' ? 'test' : 'alert',
          host: typeof e.host === 'string' ? e.host : null,
          lines: e.lines.map(String),
          results: e.results,
          attempts: Number.isInteger(e.attempts) && e.attempts > 0 ? e.attempts : 1,
        }));
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[alerts] No se pudo leer el historial de avisos:', err.message);
    }
  }

  /** Escritura atómica y en serie, como el estado de los avisos */
  save() {
    if (!this.file) return this.writing;
    const content = JSON.stringify({ version: 1, entries: this.entries });
    this.writing = this.writing.then(async () => {
      try {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        await fs.writeFile(tmp, content);
        await fs.rename(tmp, this.file);
      } catch (err) {
        console.error('[alerts] No se pudo guardar el historial de avisos:', err.message);
      }
    });
    return this.writing;
  }
}
