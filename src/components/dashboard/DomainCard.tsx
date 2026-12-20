import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Domain } from '@/types/domain';
import { formatGb, formatMbAsGb } from '@/lib/format';
import { StatusBadge } from './StatusBadge';
import { useConfig } from '@/api/queries';
import {
  Globe,
  Shield,
  Calendar,
  HardDrive,
  Activity,
  ExternalLink,
  Settings,
  MoreVertical,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const NO_DATO = 'N/D';

interface DomainCardProps {
  domain: Domain;
}

function formatDate(dateString: string): string {
  if (!dateString) return NO_DATO;
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return NO_DATO;
  return date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getDaysUntil(dateString: string): number {
  if (!dateString) return -1;
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return -1;
  const today = new Date();
  return Math.ceil((date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function formatIp(ip: unknown): string {
  if (typeof ip === 'string') return ip;
  if (ip && typeof ip === 'object' && !Array.isArray(ip)) {
    const o = ip as Record<string, unknown>;
    const val = o.ipv4 ?? o.ipv6 ?? o.ip_address ?? o.address;
    return val != null ? String(val) : 'N/A';
  }
  return 'N/A';
}

export function DomainCard({ domain }: DomainCardProps) {
  const { data: config } = useConfig();
  const pleskPanelBase = config?.pleskPanelBase ?? null;

  const diskUsage = Number(domain.diskUsage) || 0;
  const diskQuota = Number(domain.diskQuota) || 0;
  const hasDiskData = diskQuota > 1;
  const diskPercentage = hasDiskData ? (diskUsage / diskQuota) * 100 : 0;
  const sslDaysLeft = getDaysUntil(domain.sslExpiry);
  const domainDaysLeft = getDaysUntil(domain.domainExpiry);

  const handleAbrirSitio = () => {
    window.open(`https://${domain.name}`, '_blank', 'noopener,noreferrer');
  };

  const handleConfigurar = () => {
    if (!pleskPanelBase) return;
    const type = domain.pleskOverviewType ?? 'domain';
    const url = `${pleskPanelBase}/smb/web/overview/id/${domain.id}/type/${type}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleRenovarSSL = () => {
    if (pleskPanelBase) {
      window.open(`${pleskPanelBase}/modules/sslit/index.php/index/certificate/id/${domain.id}`, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <Card className="bg-card border-border card-hover group">
      <CardContent className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Globe className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h3 className="font-mono font-semibold text-foreground group-hover:text-primary transition-colors">
                {domain.name}
              </h3>
              <p className="font-mono text-xs text-muted-foreground">{formatIp(domain.ip)}</p>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-popover border-border">
              <DropdownMenuItem className="gap-2 cursor-pointer" onSelect={handleAbrirSitio}>
                <ExternalLink className="h-4 w-4" />
                Abrir sitio
              </DropdownMenuItem>
              <DropdownMenuItem
                className="gap-2 cursor-pointer"
                onSelect={handleConfigurar}
                disabled={!pleskPanelBase}
                title={!pleskPanelBase ? 'Configura PLESK_PUBLIC_URL en el servidor' : undefined}
              >
                <Settings className="h-4 w-4" />
                Configurar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="gap-2 cursor-pointer"
                onSelect={handleRenovarSSL}
                disabled={!pleskPanelBase}
                title={!pleskPanelBase ? 'Configura PLESK_PUBLIC_URL en el servidor' : undefined}
              >
                <Shield className="h-4 w-4" />
                Renovar SSL
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Status Badges */}
        <div className="flex flex-wrap gap-2 mb-4">
          {domain.isSubdomain && (
            <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              Subdominio
            </span>
          )}
          <StatusBadge status={domain.status} type="domain" />
          <StatusBadge status={domain.sslStatus} type="ssl" />
        </div>

        {/* Info Grid */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="p-2.5 rounded-lg bg-secondary/50 border border-border">
            <div className="flex items-center gap-1.5 mb-1">
              <Shield className="h-3 w-3 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">SSL Expira</span>
            </div>
            <p className="font-mono text-sm">
              {domain.sslExpiry ? (
                <>
                  {formatDate(domain.sslExpiry)}
                  {sslDaysLeft > 0 && sslDaysLeft <= 30 && (
                    <span className="ml-1 text-warning text-xs">({sslDaysLeft}d)</span>
                  )}
                </>
              ) : NO_DATO}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-secondary/50 border border-border">
            <div className="flex items-center gap-1.5 mb-1">
              <Calendar className="h-3 w-3 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">Dominio Expira</span>
            </div>
            <p className="font-mono text-sm">
              {formatDate(domain.domainExpiry)}
              {domainDaysLeft > 0 && domainDaysLeft <= 60 && (
                <span className="ml-1 text-warning text-xs">({domainDaysLeft}d)</span>
              )}
            </p>
          </div>
        </div>

        {/* Disk Usage */}
        <div className="space-y-2 mb-3">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <HardDrive className="h-3 w-3 text-muted-foreground" />
              <span className="text-muted-foreground">Espacio en disco</span>
            </div>
            <span className="font-mono text-muted-foreground">
              {hasDiskData
                ? `${formatMbAsGb(diskUsage)} / ${formatMbAsGb(diskQuota, 0)}`
                : NO_DATO}
            </span>
          </div>
          {hasDiskData && <Progress value={diskPercentage} className="h-1.5" />}
        </div>

        {/* Bandwidth */}
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <Activity className="h-3 w-3 text-muted-foreground" />
            <span className="text-muted-foreground">Ancho de banda (mes)</span>
          </div>
          <span className="font-mono text-primary">
            {(domain.bandwidth ?? 0) > 0 ? (
              <span title={domain.sharedStats ? 'Tráfico de toda la suscripción, compartido con su dominio principal' : undefined}>
                {formatGb(domain.bandwidth)}{domain.sharedStats && <span className="text-muted-foreground">*</span>}
              </span>
            ) : NO_DATO}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
