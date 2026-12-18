import { describe, expect, it } from 'vitest';
import { countByLevel, filterLogLines, formatBytes } from '@/lib/logs';
import type { LogLine } from '@/types/domain';

const lines: LogLine[] = [
  { text: '[error] open() "/var/www/tienda/favicon.ico" failed', level: 'error' },
  { text: '[warn] upstream buffered', level: 'warning' },
  { text: '[notice] señal recibida', level: 'info' },
];

describe('filterLogLines', () => {
  it('filtra por nivel mínimo', () => {
    expect(filterLogLines(lines, 'all', '')).toHaveLength(3);
    expect(filterLogLines(lines, 'warning', '').map((l) => l.level)).toEqual(['error', 'warning']);
    expect(filterLogLines(lines, 'error', '').map((l) => l.level)).toEqual(['error']);
  });

  it('busca texto sin mayúsculas ni tildes, combinado con el nivel', () => {
    expect(filterLogLines(lines, 'all', 'SENAL')).toEqual([lines[2]]);
    expect(filterLogLines(lines, 'warning', 'senal')).toEqual([]);
    expect(filterLogLines(lines, 'all', 'tienda')).toEqual([lines[0]]);
  });
});

describe('countByLevel', () => {
  it('cuenta cada nivel', () => {
    expect(countByLevel(lines)).toEqual({ error: 1, warning: 1, info: 1 });
  });
});

describe('formatBytes', () => {
  it('usa B, KB y MB con coma decimal', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(48213)).toBe('47,1 KB');
    expect(formatBytes(3.2 * 1024 * 1024)).toBe('3,2 MB');
  });
});
