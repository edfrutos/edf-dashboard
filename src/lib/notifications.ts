import type { Domain, ServerService } from '@/types/domain';
import { daysUntil, describeSslAlert, getSslAlerts } from '@/lib/sslAlerts';

/** Días de antelación con que se avisa de la caducidad de un dominio (igual que con SSL). */
export const DOMAIN_EXPIRY_WARNING_DAYS = 30;

export type NotificationSeverity = 'critical' | 'warning';
export type NotificationCategory = 'service' | 'ssl' | 'domain';

export interface DashboardNotification {
  /** Estable entre refrescos: sirve de key y para comparar */
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  description: string;
  /** Ruta del dashboard que muestra el detalle */
  href: string;
}

const SEVERITY_ORDER: Record<NotificationSeverity, number> = { critical: 0, warning: 1 };
const CATEGORY_ORDER: Record<NotificationCategory, number> = { service: 0, ssl: 1, domain: 2 };

const SERVICE_STATE_LABEL: Record<string, string> = { stopped: 'detenido' };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Servicios que no están en marcha, salvo los detenidos a propósito (PLESK_SERVICES_EXPECTED_STOPPED). */
export function getServiceNotifications(services: readonly ServerService[] | null | undefined): DashboardNotification[] {
  if (!Array.isArray(services)) return [];
  return services
    .filter((s) => s && s.id && s.state !== 'running' && !s.expectedStopped)
    .map((s) => ({
      id: `service:${s.id}`,
      category: 'service',
      severity: 'critical',
      title: s.title || s.id,
      description: `Servicio ${SERVICE_STATE_LABEL[s.state] ?? `en estado «${s.state}»`}`,
      href: '/servidor',
    }));
}

export function getSslNotifications(domains: readonly Domain[] | null | undefined, now: Date): DashboardNotification[] {
  return getSslAlerts(domains, now).map((a) => ({
    id: `ssl:${a.domainId}`,
    category: 'ssl',
    severity: a.kind === 'expiring' ? 'warning' : 'critical',
    title: a.domainName,
    description: describeSslAlert(a),
    href: `/ssl?q=${encodeURIComponent(a.domainName)}`,
  }));
}

/**
 * Dominios expirados (estado de Plesk) o que caducan en los próximos 30 días.
 * No avisa de los inactivos (suspendidos o desactivados): suelen estarlo a propósito.
 * Una fecha ya pasada con el dominio activo tampoco avisa: Plesk no la está aplicando.
 */
export function getDomainNotifications(domains: readonly Domain[] | null | undefined, now: Date): DashboardNotification[] {
  if (!Array.isArray(domains)) return [];
  const seen = new Set<string>();
  const result: DashboardNotification[] = [];
  for (const d of domains) {
    if (!d || typeof d.id !== 'string' || d.id.trim() === '' || seen.has(d.id)) continue;
    seen.add(d.id);
    const base = { id: `domain:${d.id}`, category: 'domain' as const, title: d.name, href: `/dominios?q=${encodeURIComponent(d.name)}` };
    if (d.status === 'expired') {
      result.push({ ...base, severity: 'critical', description: 'Dominio expirado en Plesk' });
      continue;
    }
    if (d.status !== 'active') continue;
    const days = daysUntil(d.domainExpiry, now);
    if (days === null || days < 0 || days > DOMAIN_EXPIRY_WARNING_DAYS) continue;
    result.push({
      ...base,
      severity: 'warning',
      description: days === 0 ? 'El dominio caduca hoy' : `El dominio caduca en ${plural(days, 'día', 'días')}`,
    });
  }
  return result;
}

export interface NotificationSources {
  domains?: readonly Domain[] | null;
  services?: readonly ServerService[] | null;
  now?: Date;
}

/** Todas las notificaciones: primero las críticas; dentro de cada gravedad, servicios, SSL y dominios. */
export function getNotifications({ domains, services, now = new Date() }: NotificationSources): DashboardNotification[] {
  const all = [
    ...getServiceNotifications(services),
    ...getSslNotifications(domains, now),
    ...getDomainNotifications(domains, now),
  ];
  // sort es estable: se conserva el orden interno de cada categoría (p. ej. SSL por plazo)
  return all.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category],
  );
}
