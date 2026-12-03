import type { Domain } from '@/types/domain';

export type DomainSortColumn = 'name' | 'status' | 'sslStatus' | 'domainExpiry' | 'diskUsage' | 'bandwidth';
export type SortDirection = 'asc' | 'desc';

export interface DomainSort {
  column: DomainSortColumn;
  direction: SortDirection;
}

const STATUS_ORDER: Record<string, number> = { active: 0, pending: 1, inactive: 2, expired: 3 };
const SSL_ORDER: Record<string, number> = { valid: 0, expiring: 1, unknown: 2, none: 3, untrusted: 4, expired: 5 };

/** Siguiente orden al pulsar una columna: misma columna asc → desc; si no, asc. */
export function nextSort(current: DomainSort | null, column: DomainSortColumn): DomainSort {
  const direction = current?.column === column && current.direction === 'asc' ? 'desc' : 'asc';
  return { column, direction };
}

/** Devuelve una copia ordenada. Debe aplicarse al listado completo antes de paginar. */
export function sortDomains(domains: Domain[], sort: DomainSort | null): Domain[] {
  if (!sort) return domains;
  const dir = sort.direction === 'asc' ? 1 : -1;
  return [...domains].sort((a, b) => {
    let cmp = 0;
    switch (sort.column) {
      case 'name':
        cmp = (a.name ?? '').localeCompare(b.name ?? '');
        break;
      case 'status':
        cmp = (STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99);
        break;
      case 'sslStatus':
        cmp = (SSL_ORDER[a.sslStatus] ?? 99) - (SSL_ORDER[b.sslStatus] ?? 99);
        break;
      case 'domainExpiry':
        cmp = new Date(a.domainExpiry || 0).getTime() - new Date(b.domainExpiry || 0).getTime();
        break;
      case 'diskUsage':
        cmp = (a.diskUsage ?? 0) - (b.diskUsage ?? 0);
        break;
      case 'bandwidth':
        cmp = (a.bandwidth ?? 0) - (b.bandwidth ?? 0);
        break;
    }
    return cmp * dir;
  });
}
