import { cn } from '@/lib/utils';
import { DomainStatus, SSLStatus } from '@/types/domain';
import { DOMAIN_STATUS_LABELS, SSL_STATUS_LABELS } from '@/lib/statusLabels';

interface StatusBadgeProps {
  status: DomainStatus | SSLStatus;
  type: 'domain' | 'ssl';
  title?: string;
}

const domainStatusClass: Record<DomainStatus, string> = {
  active: 'bg-success/20 text-success border-success/30',
  inactive: 'bg-muted text-muted-foreground border-muted',
  expired: 'bg-destructive/20 text-destructive border-destructive/30',
  pending: 'bg-warning/20 text-warning border-warning/30',
};

const sslStatusClass: Record<SSLStatus, string> = {
  valid: 'bg-success/20 text-success border-success/30',
  expiring: 'bg-warning/20 text-warning border-warning/30',
  expired: 'bg-destructive/20 text-destructive border-destructive/30',
  untrusted: 'bg-destructive/20 text-destructive border-destructive/30',
  unknown: 'bg-muted text-muted-foreground border-dashed border-muted-foreground/40',
  none: 'bg-muted text-muted-foreground border-muted',
};

export function StatusBadge({ status, type, title }: StatusBadgeProps) {
  const config = type === 'domain'
    ? { label: DOMAIN_STATUS_LABELS[status as DomainStatus], className: domainStatusClass[status as DomainStatus] }
    : { label: SSL_STATUS_LABELS[status as SSLStatus], className: sslStatusClass[status as SSLStatus] };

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
