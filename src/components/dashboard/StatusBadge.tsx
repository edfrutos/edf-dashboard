import { cn } from '@/lib/utils';
import { DomainStatus, SSLStatus } from '@/types/domain';

interface StatusBadgeProps {
  status: DomainStatus | SSLStatus;
  type: 'domain' | 'ssl';
  title?: string;
}

const domainStatusConfig: Record<DomainStatus, { label: string; className: string }> = {
  active: { label: 'Activo', className: 'bg-success/20 text-success border-success/30' },
  inactive: { label: 'Inactivo', className: 'bg-muted text-muted-foreground border-muted' },
  expired: { label: 'Expirado', className: 'bg-destructive/20 text-destructive border-destructive/30' },
  pending: { label: 'Pendiente', className: 'bg-warning/20 text-warning border-warning/30' },
};

const sslStatusConfig: Record<SSLStatus, { label: string; className: string }> = {
  valid: { label: 'Certificado válido', className: 'bg-success/20 text-success border-success/30' },
  expiring: { label: 'Próximo a vencer', className: 'bg-warning/20 text-warning border-warning/30' },
  expired: { label: 'Certificado vencido', className: 'bg-destructive/20 text-destructive border-destructive/30' },
  untrusted: { label: 'No confiable', className: 'bg-destructive/20 text-destructive border-destructive/30' },
  unknown: { label: 'Comprobación fallida', className: 'bg-muted text-muted-foreground border-dashed border-muted-foreground/40' },
  none: { label: 'Sin certificado', className: 'bg-muted text-muted-foreground border-muted' },
};

export function StatusBadge({ status, type, title }: StatusBadgeProps) {
  const config = type === 'domain' 
    ? domainStatusConfig[status as DomainStatus] 
    : sslStatusConfig[status as SSLStatus];

  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border',
        config.className
      )}
    >
      {config.label}
    </span>
  );
}
