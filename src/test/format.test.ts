import { describe, it, expect } from 'vitest';
import { formatGb, formatMbAsGb } from '@/lib/format';

describe('formatGb', () => {
  it('no pierde tráfico pequeño al sumar antes de redondear', () => {
    const fiveMiB = 5 / 1024; // GB
    const total = Array.from({ length: 200 }, () => fiveMiB).reduce((a, b) => a + b, 0);
    expect(formatGb(total)).toBe('0.98 GB');
  });
  it('muestra valores por debajo del redondeo', () => {
    expect(formatGb(0.001)).toBe('< 0.01 GB');
    expect(formatGb(0)).toBe('0 GB');
  });
});

describe('formatMbAsGb', () => {
  it('usa GB binarios, como el backend', () => {
    expect(formatMbAsGb(10240, 0)).toBe('10 GB');
    expect(formatMbAsGb(2340)).toBe('2.3 GB');
    expect(formatMbAsGb(NaN)).toBe('0 GB');
  });
});
