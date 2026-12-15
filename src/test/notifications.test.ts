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
  it('avisa de expirados y de los que caducan en ≤ 30 días; no de fechas pasadas', () => {
    const n = getDomainNotifications(
      [
        domain('1', 'expirado.es', { status: 'expired' }),
        domain('2', 'pronto.es', { domainExpiry: '2026-12-18' }),
        domain('3', 'hoy.es', { domainExpiry: '2026-12-08' }),
        domain('4', 'lejos.es', { domainExpiry: '2027-01-08' }), // 31 días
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

describe('dominios inactivos', () => {
  it('avisa de los inactivos salvo los esperados, sin mirar su caducidad', () => {
    const n = getDomainNotifications(
      [
        domain('5', 'suspendido.es', { status: 'inactive', domainExpiry: '2026-12-10' }),
        domain('8', 'aparcado.es', { status: 'inactive', expectedInactive: true }),
        domain('9', 'pendiente.es', { status: 'pending' }),
      ],
      NOW,
    );
    expect(n.map((x) => [x.id, x.severity, x.description])).toEqual([
      ['domain:5', 'warning', 'Dominio suspendido o desactivado en Plesk'],
    ]);
  });

  it('agrupa los subdominios inactivos en el aviso de su dominio inactivo', () => {
    const sub = (id: string, name: string, parent: number, extra: Partial<Domain> = {}) =>
      domain(id, name, { status: 'inactive', isSubdomain: true, baseDomainId: parent, ...extra });
    const n = getDomainNotifications(
      [
        domain('1', 'suspendido.es', { status: 'inactive' }),
        sub('2', 'blog.suspendido.es', 1),
        sub('3', 'tienda.suspendido.es', 1),
        domain('10', 'activo.es'),
        sub('11', 'viejo.activo.es', 10),
        domain('20', 'uno.es', { status: 'inactive' }),
        sub('21', 'a.uno.es', 20),
      ],
      NOW,
    );
    expect(n.map((x) => [x.title, x.description])).toEqual([
      ['suspendido.es', 'Dominio suspendido o desactivado en Plesk, con 2 subdominios'],
      ['viejo.activo.es', 'Dominio suspendido o desactivado en Plesk'],
      ['uno.es', 'Dominio suspendido o desactivado en Plesk, con 1 subdominio'],
    ]);
  });

  it('no avisa del SSL de los inactivos esperados, pero sí del de los demás', () => {
    const n = getNotifications({
      now: NOW,
      domains: [
        domain('1', 'aparcado.es', { status: 'inactive', expectedInactive: true, sslStatus: 'expired', sslExpiry: '2026-11-01' }),
        domain('2', 'olvidado.es', { status: 'inactive', sslStatus: 'expired', sslExpiry: '2026-11-01' }),
      ],
    });
    expect(n.map((x) => x.id)).toEqual(['ssl:2', 'domain:2']);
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
