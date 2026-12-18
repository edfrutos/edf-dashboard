import { describe, expect, it } from 'vitest';
import { actionClassLabel, actionTone, actionTypeLabel, filterActionLog, formatRelative } from '@/lib/actionLog';
import type { ActionLogEvent } from '@/types/domain';

const event = (over: Partial<ActionLogEvent>): ActionLogEvent => ({
  id: 1, type: 'updated', time: 0, class: 'dns_zone', objectId: 'ejemplo.es', user: 'admin', host: '203.0.113.7', ...over,
});

describe('etiquetas del Registro de acciones', () => {
  it('traduce tipos y clases conocidos', () => {
    expect(actionTypeLabel('status_changed')).toBe('Cambio de estado');
    expect(actionClassLabel('mailname')).toBe('Buzón de correo');
    expect(actionClassLabel('db-user')).toBe('Usuario de base de datos');
  });

  it('muestra tal cual los valores que Plesk añada en el futuro', () => {
    expect(actionTypeLabel('migrated')).toBe('migrated');
    expect(actionClassLabel('wp_instance')).toBe('wp_instance');
    expect(actionTypeLabel('')).toBe('Desconocida');
  });

  it('colorea altas, bajas y avisos', () => {
    expect(actionTone('created')).toBe('create');
    expect(actionTone('deleted')).toBe('delete');
    expect(actionTone('stopped')).toBe('warning');
    expect(actionTone('updated')).toBe('neutral');
  });
});

describe('filterActionLog', () => {
  const events = [
    event({ id: 1, objectId: 'tienda.es', user: 'admin' }),
    event({ id: 2, class: 'mailname', objectId: 'info@blog.net', user: 'cliente', host: '192.0.2.5' }),
    event({ id: 3, type: 'deleted', class: 'db', objectId: 'wp_pruebas' }),
  ];

  it('sin texto devuelve todo', () => {
    expect(filterActionLog(events, '  ')).toBe(events);
  });

  it('busca en objeto, usuario e IP sin distinguir mayúsculas', () => {
    expect(filterActionLog(events, 'TIENDA').map((e) => e.id)).toEqual([1]);
    expect(filterActionLog(events, 'cliente').map((e) => e.id)).toEqual([2]);
    expect(filterActionLog(events, '192.0.2').map((e) => e.id)).toEqual([2]);
  });

  it('busca en los textos traducidos ignorando las tildes', () => {
    expect(filterActionLog(events, 'buzon').map((e) => e.id)).toEqual([2]);
    expect(filterActionLog(events, 'eliminación').map((e) => e.id)).toEqual([3]);
  });
});

describe('formatRelative', () => {
  const NOW = Date.UTC(2026, 11, 18, 12);
  const MIN = 60 * 1000;

  it('usa minutos, horas y días', () => {
    expect(formatRelative(NOW - 20 * 1000, NOW)).toBe('ahora');
    expect(formatRelative(NOW - 5 * MIN, NOW)).toBe('hace 5 min');
    expect(formatRelative(NOW - 3 * 60 * MIN, NOW)).toBe('hace 3 h');
    expect(formatRelative(NOW - 24 * 60 * MIN, NOW)).toBe('hace 1 día');
    expect(formatRelative(NOW - 3 * 24 * 60 * MIN, NOW)).toBe('hace 3 días');
  });

  it('pasada una semana muestra la fecha', () => {
    expect(formatRelative(NOW - 10 * 24 * 60 * MIN, NOW)).toMatch(/8 dic 2026/);
  });

  it('un reloj adelantado no da tiempos negativos', () => {
    expect(formatRelative(NOW + 5 * MIN, NOW)).toBe('ahora');
  });
});
