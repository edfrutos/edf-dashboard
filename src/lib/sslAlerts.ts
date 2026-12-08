import type { Domain, SSLStatus } from '@/types/domain';

/** Estados SSL que generan alerta. 'unknown' no: es un fallo puntual de la comprobación, no del certificado. */
export type SslAlertKind = Extract<SSLStatus, 'expired' | 'expiring' | 'untrusted'>;

export interface SslAlert {
  domainId: string;
  domainName: string;
  kind: SslAlertKind;
  /** Fecha de caducidad tal como llega (YYYY-MM-DD) o '' si no se conoce */
  expiry: string;
  /** Días que faltan para la caducidad (negativo si ya pasó); null si la fecha no es válida */
  daysLeft: number | null;
  /** Causa de 'untrusted' (p. ej. DEPTH_ZERO_SELF_SIGNED_CERT) */
  error?: string;
}

const SEVERITY: Record<SslAlertKind, number> = { expired: 0, untrusted: 1, expiring: 2 };
const DAY_MS = 24 * 60 * 60 * 1000;

/** Días naturales entre hoy (fecha local) y una fecha YYYY-MM-DD. null si no se puede interpretar. */
export function daysUntil(dateString: string, now: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateString ?? '');
  if (!match) return null;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(target)) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / DAY_MS);
}

/**
 * Alertas SSL de una lista de dominios, de más a menos grave:
 * vencidos, no confiables y próximos a vencer (≤ 30 días, criterio del backend).
 * Dentro de cada grupo, primero los que vencen antes. Ignora dominios duplicados o sin id.
 */
export function getSslAlerts(domains: readonly Domain[] | null | undefined, now: Date = new Date()): SslAlert[] {
  if (!Array.isArray(domains)) return [];
  const seen = new Set<string>();
  const alerts: SslAlert[] = [];
  for (const d of domains) {
    if (!d || typeof d.id !== 'string' || d.id.trim() === '' || seen.has(d.id)) continue;
    seen.add(d.id);
    const kind = d.sslStatus;
    if (kind !== 'expired' && kind !== 'expiring' && kind !== 'untrusted') continue;
    const alert: SslAlert = {
      domainId: d.id,
      domainName: d.name,
      kind,
      expiry: d.sslExpiry ?? '',
      daysLeft: daysUntil(d.sslExpiry, now),
    };
    if (kind === 'untrusted' && d.sslError) alert.error = d.sslError;
    alerts.push(alert);
  }
  return alerts.sort(
    (a, b) =>
      SEVERITY[a.kind] - SEVERITY[b.kind] ||
      (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) ||
      a.domainName.localeCompare(b.domainName, 'es'),
  );
}

/** Texto breve de una alerta para la campana de notificaciones. */
export function describeSslAlert(alert: SslAlert): string {
  const { kind, daysLeft } = alert;
  if (kind === 'untrusted') return alert.error ? `Certificado no confiable (${alert.error})` : 'Certificado no confiable';
  if (kind === 'expired') {
    if (daysLeft === null || daysLeft >= 0) return 'Certificado vencido';
    const ago = -daysLeft;
    return `Certificado vencido hace ${ago} ${ago === 1 ? 'día' : 'días'}`;
  }
  // expiring: el backend lo marca con ≤ 30 días; si la fecha ya pasó o falta, no inventamos plazo
  if (daysLeft === null || daysLeft < 0) return 'Certificado próximo a vencer';
  if (daysLeft === 0) return 'El certificado vence hoy';
  return `El certificado vence en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}`;
}
