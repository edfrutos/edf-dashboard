import type { DomainStatus, SSLStatus } from '@/types/domain';

/** Etiquetas en español de los estados; las comparten la interfaz y la exportación CSV. */
export const DOMAIN_STATUS_LABELS: Record<DomainStatus, string> = {
  active: 'Activo',
  inactive: 'Inactivo',
  expired: 'Expirado',
  pending: 'Pendiente',
};

export const SSL_STATUS_LABELS: Record<SSLStatus, string> = {
  valid: 'Certificado válido',
  expiring: 'Próximo a vencer',
  expired: 'Certificado vencido',
  untrusted: 'No confiable',
  unknown: 'Comprobación fallida',
  none: 'Sin certificado',
};
