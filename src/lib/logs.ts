import type { LogLevel, LogLine } from '@/types/domain';
import { normalizeSearch } from '@/lib/text';

/** Qué líneas mostrar: todas, errores y avisos, o solo errores */
export type LogLevelFilter = 'all' | 'warning' | 'error';

const RANK: Record<LogLevel, number> = { info: 0, warning: 1, error: 2 };
const MIN_RANK: Record<LogLevelFilter, number> = { all: 0, warning: 1, error: 2 };

export function filterLogLines(lines: LogLine[], level: LogLevelFilter, query: string): LogLine[] {
  const q = normalizeSearch(query.trim());
  return lines.filter((l) => RANK[l.level] >= MIN_RANK[level] && (!q || normalizeSearch(l.text).includes(q)));
}

export function countByLevel(lines: LogLine[]): Record<LogLevel, number> {
  const counts: Record<LogLevel, number> = { error: 0, warning: 0, info: 0 };
  for (const l of lines) counts[l.level] += 1;
  return counts;
}

/** Tamaño legible: 512 B, 47,1 KB, 3,2 MB */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString('es-ES', { maximumFractionDigits: 1 })} ${units[unit]}`;
}
