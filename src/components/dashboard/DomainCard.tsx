import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Domain } from '@/types/domain';
import { StatusBadge } from './StatusBadge';
import { 
  Globe, 
  Shield, 
  Calendar, 
  HardDrive, 
  Activity,
  ExternalLink,
  Settings,
  MoreVertical
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface DomainCardProps {
  domain: Domain;
}

function formatDate(dateString: string): string {
  if (!dateString) return 'N/A';
  const date = new Date(dateString);
  return date.toLocaleDateString('es-ES', { 
    day: '2-digit', 
    month: 'short', 
    year: 'numeric' 
  });
}

function getDaysUntil(dateString: string): number {
  if (!dateString) return -1;
  const date = new Date(dateString);
  const today = new Date();
  const diffTime = date.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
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
  const diskUsage = Number(domain.diskUsage) || 0;
  const diskQuota = Number(domain.diskQuota) || 0;
  const hasDiskData = diskQuota > 1;
  const diskPercentage = hasDiskData ? (diskUsage / diskQuota) * 100 : 0;
  const sslDaysLeft = getDaysUntil(domain.sslExpiry);
  const domainDaysLeft = getDaysUntil(domain.domainExpiry);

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
              <DropdownMenuItem className="gap-2">
                <ExternalLink className="h-4 w-4" />
                Abrir sitio
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2">
                <Settings className="h-4 w-4" />
                Configurar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2">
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
              ) : 'N/A'}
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
                ? `${(diskUsage / 1000).toFixed(1)} GB / ${(diskQuota / 1000).toFixed(0)} GB`
                : 'N/A'}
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
            {(domain.bandwidth ?? 0) > 0 ? `${domain.bandwidth} GB` : 'N/A'}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
