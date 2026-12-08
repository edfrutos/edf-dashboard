import { describe, it, expect } from 'vitest';
import { daysUntil, describeSslAlert, getSslAlerts } from '@/lib/sslAlerts';
import type { Domain } from '@/types/domain';

const NOW = new Date(2026, 11, 8, 15, 30); // 8 dic 2026, hora local

function domain(id: string, name: string, sslStatus: Domain['sslStatus'], sslExpiry: string, extra: Partial<Domain> = {}): Domain {
  return {
    id, name, ip: '127.0.0.1', status: 'active', sslStatus, sslExpiry,
    domainExpiry: '', diskUsage: 0, diskQuota: 0, bandwidth: 0, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

describe('daysUntil', () => {
  it('cuenta días naturales sin depender de la hora', () => {
    expect(daysUntil('2026-12-08', NOW)).toBe(0);
    expect(daysUntil('2026-12-09', NOW)).toBe(1);
    expect(daysUntil('2027-01-07', NOW)).toBe(30);
    expect(daysUntil('2026-12-01', NOW)).toBe(-7);
  });
  it('devuelve null si la fecha no es válida', () => {
    expect(daysUntil('', NOW)).toBeNull();
    expect(daysUntil('N/D', NOW)).toBeNull();
  });
});

describe('getSslAlerts', () => {
  it('incluye vencidos, no confiables y próximos a vencer, ordenados por gravedad y plazo', () => {
    const alerts = getSslAlerts(
      [
        domain('1', 'ok.es', 'valid', '2027-06-01'),
        domain('2', 'tarde.es', 'expiring', '2026-12-30'),
        domain('3', 'pronto.es', 'expiring', '2026-12-10'),
        domain('4', 'caducado.es', 'expired', '2026-11-01'),
        domain('5', 'autofirmado.es', 'untrusted', '2027-03-01', { sslError: 'DEPTH_ZERO_SELF_SIGNED_CERT' }),
        domain('6', 'fallo.es', 'unknown', ''),
        domain('7', 'sin.es', 'none', ''),
      ],
      NOW,
    );
    expect(alerts.map((a) => a.domainName)).toEqual(['caducado.es', 'autofirmado.es', 'pronto.es', 'tarde.es']);
    expect(alerts[1].error).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
    expect(alerts[2].daysLeft).toBe(2);
  });
  it('ignora duplicados, ids vacíos y entradas no válidas', () => {
    const d = domain('1', 'a.es', 'expired', '2026-11-01');
    expect(getSslAlerts([d, d, domain('', 'b.es', 'expired', '')], NOW)).toHaveLength(1);
    expect(getSslAlerts(undefined, NOW)).toEqual([]);
  });
});

describe('describeSslAlert', () => {
  const alertFor = (d: Domain) => getSslAlerts([d], NOW)[0];
  it('describe el plazo restante o transcurrido', () => {
    expect(describeSslAlert(alertFor(domain('1', 'a.es', 'expiring', '2026-12-09')))).toBe('El certificado vence en 1 día');
    expect(describeSslAlert(alertFor(domain('1', 'a.es', 'expiring', '2026-12-08')))).toBe('El certificado vence hoy');
    expect(describeSslAlert(alertFor(domain('1', 'a.es', 'expired', '2026-12-05')))).toBe('Certificado vencido hace 3 días');
    expect(describeSslAlert(alertFor(domain('1', 'a.es', 'untrusted', '')))).toBe('Certificado no confiable');
  });
  it('no inventa plazos cuando la fecha no cuadra con el estado', () => {
    expect(describeSslAlert(alertFor(domain('1', 'a.es', 'expiring', '2025-02-10')))).toBe('Certificado próximo a vencer');
    expect(describeSslAlert(alertFor(domain('1', 'a.es', 'expired', '')))).toBe('Certificado vencido');
  });
});
