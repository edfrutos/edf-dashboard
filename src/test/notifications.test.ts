import { describe, it, expect } from 'vitest';
import { getDomainNotifications, getNotifications, getServiceNotifications } from '@/lib/notifications';
import type { Domain, ServerService } from '@/types/domain';

const NOW = new Date(2026, 11, 8, 10, 0);

function domain(id: string, name: string, extra: Partial<Domain> = {}): Domain {
  return {
    id, name, ip: '127.0.0.1', status: 'active', sslStatus: 'valid', sslExpiry: '2027-06-01',
    domainExpiry: '', diskUsage: 0, diskQuota: 0, bandwidth: 0, createdAt: '', lastUpdated: '',
    ...extra,
  };
}

describe('getServiceNotifications', () => {
  it('avisa de los servicios parados salvo los detenidos a propósito', () => {
    const services: ServerService[] = [
      { id: 'web', title: 'Apache', state: 'running' },
      { id: 'smtp', title: 'Postfix', state: 'stopped' },
      { id: 'fail2ban', title: 'Fail2Ban', state: 'stopped', expectedStopped: true },
      { id: 'named', title: '', state: 'starting' },
    ];
    const n = getServiceNotifications(services);
    expect(n.map((x) => [x.id, x.title, x.description])).toEqual([
      ['service:smtp', 'Postfix', 'Servicio detenido'],
      ['service:named', 'named', 'Servicio en estado «starting»'],
    ]);
    expect(n.every((x) => x.severity === 'critical' && x.href === '/servidor')).toBe(true);
  });
  it('sin datos de servicios no avisa', () => {
    expect(getServiceNotifications(null)).toEqual([]);
  });
});

describe('getDomainNotifications', () => {
  it('avisa de expirados y de los que caducan en ≤ 30 días; no de inactivos ni de fechas pasadas', () => {
    const n = getDomainNotifications(
      [
        domain('1', 'expirado.es', { status: 'expired' }),
        domain('2', 'pronto.es', { domainExpiry: '2026-12-18' }),
        domain('3', 'hoy.es', { domainExpiry: '2026-12-08' }),
        domain('4', 'lejos.es', { domainExpiry: '2027-01-08' }), // 31 días
        domain('5', 'suspendido.es', { status: 'inactive', domainExpiry: '2026-12-10' }),
        domain('6', 'pasado.es', { domainExpiry: '2026-11-01' }),
        domain('7', 'sin-fecha.es'),
      ],
      NOW,
    );
    expect(n.map((x) => [x.title, x.severity, x.description])).toEqual([
      ['expirado.es', 'critical', 'Dominio expirado en Plesk'],
      ['pronto.es', 'warning', 'El dominio caduca en 10 días'],
      ['hoy.es', 'warning', 'El dominio caduca hoy'],
    ]);
    expect(n[1].href).toBe('/dominios?q=pronto.es');
  });
});

describe('getNotifications', () => {
  it('ordena por gravedad y, dentro de ella, servicios, SSL y dominios', () => {
    const n = getNotifications({
      now: NOW,
      services: [{ id: 'smtp', title: 'Postfix', state: 'stopped' }],
      domains: [
        domain('1', 'a.es', { sslStatus: 'expiring', sslExpiry: '2026-12-20', domainExpiry: '2026-12-20' }),
        domain('2', 'b.es', { status: 'expired' }),
        domain('3', 'c.es', { sslStatus: 'expired', sslExpiry: '2026-11-01' }),
      ],
    });
    expect(n.map((x) => x.id)).toEqual([
      'service:smtp', // crítico
      'ssl:3', // crítico
      'domain:2', // crítico
      'ssl:1', // aviso
      'domain:1', // aviso
    ]);
  });
  it('sin fuentes no hay notificaciones', () => {
    expect(getNotifications({ now: NOW })).toEqual([]);
  });
});
