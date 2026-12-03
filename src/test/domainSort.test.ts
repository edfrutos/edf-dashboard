import { describe, it, expect } from 'vitest';
import { sortDomains, nextSort } from '@/lib/domainSort';
import type { Domain } from '@/types/domain';

const d = (name: string, diskUsage: number): Domain => ({
  id: name, name, ip: '-', status: 'active', sslStatus: 'valid', sslExpiry: '', domainExpiry: '',
  diskUsage, diskQuota: 1, bandwidth: 0, createdAt: '', lastUpdated: '',
});

describe('sortDomains', () => {
  it('ordena el listado completo, no solo una página', () => {
    const all = Array.from({ length: 45 }, (_, i) => d(`dom${String(i).padStart(2, '0')}`, i));
    const page1 = sortDomains(all, { column: 'diskUsage', direction: 'desc' }).slice(0, 20);
    expect(page1[0].name).toBe('dom44');
    expect(page1[19].name).toBe('dom25');
  });

  it('no muta el array original', () => {
    const all = [d('b', 1), d('a', 2)];
    sortDomains(all, { column: 'name', direction: 'asc' });
    expect(all[0].name).toBe('b');
  });

  it('nextSort alterna asc/desc en la misma columna', () => {
    expect(nextSort({ column: 'name', direction: 'asc' }, 'name').direction).toBe('desc');
    expect(nextSort({ column: 'name', direction: 'desc' }, 'name').direction).toBe('asc');
    expect(nextSort({ column: 'name', direction: 'desc' }, 'diskUsage')).toEqual({ column: 'diskUsage', direction: 'asc' });
  });
});
