import { describe, it, expect } from 'vitest';
import { csvCell, toCsv } from '@/lib/csv';
import { domainsCsvFilename, domainsToCsv } from '@/lib/domainsCsv';
import type { Domain } from '@/types/domain';

describe('csvCell', () => {
  it('entrecomilla los campos con separador, comillas o saltos de línea', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('dice "hola"')).toBe('"dice ""hola"""');
    expect(csvCell('dos\nlíneas')).toBe('"dos\nlíneas"');
    expect(csvCell('simple.es')).toBe('simple.es');
  });
  it('neutraliza fórmulas en texto (inyección CSV) pero no en números', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+34 600')).toBe("'+34 600");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-3)).toBe('-3');
  });
  it('usa coma decimal y no inventa valores', () => {
    expect(csvCell(1.5)).toBe('1,5');
    expect(csvCell(5 / 1024)).toBe('0,004883');
    expect(csvCell(NaN)).toBe('');
    expect(csvCell(null)).toBe('');
    expect(csvCell(true)).toBe('Sí');
  });
});

describe('toCsv', () => {
  it('empieza por BOM y usa CRLF', () => {
    const csv = toCsv([{ n: 1 }], [{ header: 'N', value: (r) => r.n }]);
    expect(csv).toBe('\uFEFFN\r\n1\r\n');
  });
});

describe('domainsToCsv', () => {
  const domain: Domain = {
    id: '2', name: 'blog.ejemplo.es', ip: '-', status: 'inactive', sslStatus: 'untrusted',
    sslExpiry: '2027-03-01', sslError: 'DEPTH_ZERO_SELF_SIGNED_CERT', domainExpiry: '',
    diskUsage: 500, diskQuota: 10240, bandwidth: 1.25, createdAt: '2024-02-01T10:00:00Z',
    lastUpdated: '', isSubdomain: true, sharedStats: true,
  };
  it('exporta cabecera y una fila por dominio con etiquetas en español', () => {
    const [header, row] = domainsToCsv([domain]).slice(1).split('\r\n');
    expect(header.split(';')).toEqual([
      'Dominio', 'Tipo', 'IP', 'Estado', 'SSL', 'Caducidad SSL', 'Detalle SSL', 'Caducidad dominio',
      'Disco usado (MB)', 'Cuota de disco (MB)', 'Tráfico del mes (GB)', 'Disco y tráfico de la suscripción', 'Creado',
    ]);
    expect(row.split(';')).toEqual([
      'blog.ejemplo.es', 'Subdominio', '', 'Inactivo', 'No confiable', '2027-03-01',
      'DEPTH_ZERO_SELF_SIGNED_CERT', '', '500', '10240', '1,25', 'Sí', '2024-02-01',
    ]);
  });
});

describe('domainsCsvFilename', () => {
  it('incluye la fecha local y marca los datos de ejemplo', () => {
    const now = new Date(2026, 0, 5, 23, 59);
    expect(domainsCsvFilename(now)).toBe('dominios-2026-01-05.csv');
    expect(domainsCsvFilename(now, true)).toBe('dominios-ejemplo-2026-01-05.csv');
  });
});
