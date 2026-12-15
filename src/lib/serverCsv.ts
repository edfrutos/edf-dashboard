import type { ServerStats } from '@/types/domain';
import { csvFilename, toCsv, type CsvColumn, type CsvValue } from '@/lib/csv';

/**
 * Instantánea del servidor en formato largo (una métrica por fila): así caben en el mismo
 * archivo las métricas fijas y la lista de servicios, que varía de un servidor a otro.
 */
export interface ServerCsvRow {
  section: string;
  metric: string;
  value: CsvValue;
  unit: string;
}

export const SERVER_CSV_COLUMNS: CsvColumn<ServerCsvRow>[] = [
  { header: 'Apartado', value: (r) => r.section },
  { header: 'Métrica', value: (r) => r.metric },
  { header: 'Valor', value: (r) => r.value },
  { header: 'Unidad', value: (r) => r.unit },
];

const SERVICE_STATE_LABELS: Record<string, string> = {
  running: 'En marcha',
  stopped: 'Detenido',
};

/** Porcentaje con un decimal; null si falta algún dato o el total no es positivo. */
function percent(used: number | null, total: number | null): number | null {
  if (used === null || total === null || !(total > 0)) return null;
  return Math.round((used / total) * 1000) / 10;
}

function localDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function serviceState(state: string, expectedStopped?: boolean): string {
  const label = SERVICE_STATE_LABELS[state] ?? state;
  return expectedStopped && state !== 'running' ? `${label} (a propósito)` : label;
}

/** Filas del CSV. Las métricas que Plesk no da quedan con el valor vacío, nunca a 0. */
export function serverStatsRows(stats: ServerStats, now: Date = new Date()): ServerCsvRow[] {
  const cpuNote =
    stats.cpuUsageNote === 'estimated' ? 'Estimada (load average)' : stats.cpuUsageNote === 'exact' ? 'Exacta' : null;
  const rows: ServerCsvRow[] = [
    { section: 'General', metric: 'Fecha de exportación', value: localDateTime(now), unit: '' },
    { section: 'General', metric: 'Servidor', value: stats.hostname, unit: '' },
    { section: 'General', metric: 'Sistema operativo', value: stats.os, unit: '' },
    { section: 'General', metric: 'Versión de Plesk', value: stats.pleskVersion, unit: '' },
    { section: 'General', metric: 'Tiempo activo', value: stats.uptime, unit: '' },
    { section: 'CPU', metric: 'Uso', value: stats.cpuUsage, unit: '%' },
  ];
  if (cpuNote) rows.push({ section: 'CPU', metric: 'Medición', value: cpuNote, unit: '' });
  rows.push(
    { section: 'Memoria', metric: 'Usada', value: stats.ramUsage, unit: 'GB' },
    { section: 'Memoria', metric: 'Total', value: stats.ramTotal, unit: 'GB' },
    { section: 'Memoria', metric: 'Uso', value: percent(stats.ramUsage, stats.ramTotal), unit: '%' },
    { section: 'Disco', metric: 'Usado', value: stats.diskUsage, unit: 'GB' },
    { section: 'Disco', metric: 'Total', value: stats.diskTotal, unit: 'GB' },
    { section: 'Disco', metric: 'Uso', value: percent(stats.diskUsage, stats.diskTotal), unit: '%' },
  );
  for (const s of stats.services ?? []) {
    rows.push({ section: 'Servicios', metric: s.title, value: serviceState(s.state, s.expectedStopped), unit: '' });
  }
  return rows;
}

export function serverStatsToCsv(stats: ServerStats, now: Date = new Date()): string {
  return toCsv(serverStatsRows(stats, now), SERVER_CSV_COLUMNS);
}

/** servidor-2026-12-08.csv; con datos de ejemplo, servidor-ejemplo-… */
export function serverCsvFilename(now: Date = new Date(), sample = false): string {
  return csvFilename('servidor', now, sample);
}
