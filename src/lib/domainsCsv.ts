import type { Domain } from '@/types/domain';
import { toCsv, type CsvColumn } from '@/lib/csv';
import { DOMAIN_STATUS_LABELS, SSL_STATUS_LABELS } from '@/lib/statusLabels';

/** Fecha tal cual (YYYY-MM-DD) para que la hoja de cálculo la reconozca; vacía si no es válida. */
function isoDate(value: string | undefined): string {
  const match = /^\d{4}-\d{2}-\d{2}/.exec(value ?? '');
  return match ? match[0] : '';
}

export const DOMAIN_CSV_COLUMNS: CsvColumn<Domain>[] = [
  { header: 'Dominio', value: (d) => d.name },
  { header: 'Tipo', value: (d) => (d.isSubdomain ? 'Subdominio' : 'Principal') },
  { header: 'IP', value: (d) => (d.ip && d.ip !== '-' ? d.ip : '') },
  { header: 'Estado', value: (d) => DOMAIN_STATUS_LABELS[d.status] ?? d.status },
  { header: 'SSL', value: (d) => SSL_STATUS_LABELS[d.sslStatus] ?? d.sslStatus },
  { header: 'Caducidad SSL', value: (d) => isoDate(d.sslExpiry) },
  { header: 'Detalle SSL', value: (d) => d.sslError ?? '' },
  { header: 'Caducidad dominio', value: (d) => isoDate(d.domainExpiry) },
  { header: 'Disco usado (MB)', value: (d) => d.diskUsage },
  { header: 'Cuota de disco (MB)', value: (d) => d.diskQuota },
  { header: 'Tráfico del mes (GB)', value: (d) => d.bandwidth },
  // Los subdominios repiten disco y tráfico de su suscripción: avisar para no sumarlos dos veces
  { header: 'Disco y tráfico de la suscripción', value: (d) => d.sharedStats === true },
  { header: 'Creado', value: (d) => isoDate(d.createdAt) },
];

export function domainsToCsv(domains: readonly Domain[]): string {
  return toCsv(domains, DOMAIN_CSV_COLUMNS);
}

/** dominios-2026-12-08.csv (fecha local); con datos de ejemplo, dominios-ejemplo-… */
export function domainsCsvFilename(now: Date = new Date(), sample = false): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `dominios-${sample ? 'ejemplo-' : ''}${date}.csv`;
}
