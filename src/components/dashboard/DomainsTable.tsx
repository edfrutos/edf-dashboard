import { useState, useMemo } from 'react';
import { Domain } from '@/types/domain';
import { StatusBadge } from './StatusBadge';
import { useConfig } from '@/api/queries';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { ExternalLink, Settings, MoreHorizontal, Shield, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

const NO_DATO = 'N/D';

type SortColumn = 'name' | 'status' | 'sslStatus' | 'domainExpiry' | 'diskUsage' | 'bandwidth';
type SortDirection = 'asc' | 'desc';

interface DomainsTableProps {
  domains: Domain[];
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

const STATUS_ORDER = { active: 0, pending: 1, inactive: 2, expired: 3 };
const SSL_ORDER = { valid: 0, expiring: 1, none: 2, expired: 3 };

function SortHeader({
  label,
  column,
  sortColumn,
  sortDirection,
  onSort,
}: {
  label: string;
  column: SortColumn;
  sortColumn: SortColumn | null;
  sortDirection: 'asc' | 'desc';
  onSort: (col: SortColumn) => void;
}) {
  const isActive = sortColumn === column;
  return (
    <TableHead
      className={cn(
        'text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors',
        isActive && 'text-foreground'
      )}
      onClick={() => onSort(column)}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {isActive ? (
          sortDirection === 'asc' ? (
            <ArrowUp className="h-3.5 w-3.5" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5" />
          )
        ) : (
          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
        )}
      </span>
    </TableHead>
  );
}

export function DomainsTable({ domains }: DomainsTableProps) {
  const { data: config } = useConfig();
  const pleskPanelBase = config?.pleskPanelBase ?? null;
  const [sortColumn, setSortColumn] = useState<SortColumn | null>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (column: SortColumn) => {
    const nextDir = sortColumn === column && sortDirection === 'asc' ? 'desc' : 'asc';
    setSortColumn(column);
    setSortDirection(nextDir);
  };

  const sortedDomains = useMemo(() => {
    if (!sortColumn) return domains;
    const dir = sortDirection === 'asc' ? 1 : -1;
    return [...domains].sort((a, b) => {
      let cmp = 0;
      switch (sortColumn) {
        case 'name':
          cmp = (a.name ?? '').localeCompare(b.name ?? '');
          break;
        case 'status':
          cmp = (STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99);
          break;
        case 'sslStatus':
          cmp = (SSL_ORDER[a.sslStatus] ?? 99) - (SSL_ORDER[b.sslStatus] ?? 99);
          break;
        case 'domainExpiry':
          cmp = (new Date(a.domainExpiry || 0).getTime() - new Date(b.domainExpiry || 0).getTime());
          break;
        case 'diskUsage':
          cmp = (a.diskUsage ?? 0) - (b.diskUsage ?? 0);
          break;
        case 'bandwidth':
          cmp = (a.bandwidth ?? 0) - (b.bandwidth ?? 0);
          break;
      }
      return cmp * dir;
    });
  }, [domains, sortColumn, sortDirection]);

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            <SortHeader label="Dominio" column="name" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
            <SortHeader label="Estado" column="status" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
            <SortHeader label="SSL" column="sslStatus" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
            <SortHeader label="Expira Dominio" column="domainExpiry" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
            <SortHeader label="Disco" column="diskUsage" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
            <SortHeader label="Ancho de banda" column="bandwidth" sortColumn={sortColumn} sortDirection={sortDirection} onSort={handleSort} />
            <TableHead className="text-muted-foreground text-right">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedDomains.map((domain) => {
            const diskQuota = Number(domain.diskQuota) || 0;
            const diskUsage = Number(domain.diskUsage) || 0;
            const hasDiskData = diskQuota > 1;
            const diskPercentage = hasDiskData ? (diskUsage / diskQuota) * 100 : 0;
            return (
              <TableRow key={domain.id} className="border-border hover:bg-secondary/30">
                <TableCell>
                  <div>
                    <p className="font-mono font-medium text-foreground">{domain.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{domain.ip}</p>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge status={domain.status} type="domain" />
                </TableCell>
                <TableCell>
                  <StatusBadge status={domain.sslStatus} type="ssl" />
                </TableCell>
                <TableCell className="font-mono text-sm">
                  {formatDate(domain.domainExpiry)}
                </TableCell>
                <TableCell>
                  <div className="w-24 space-y-1">
                    {hasDiskData && <Progress value={diskPercentage} className="h-1.5" />}
                    <p className="font-mono text-xs text-muted-foreground">
                      {hasDiskData ? `${(diskUsage / 1000).toFixed(1)} GB` : NO_DATO}
                    </p>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-sm text-primary">
                  {(domain.bandwidth ?? 0) > 0 ? `${domain.bandwidth} GB` : NO_DATO}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => window.open(`https://${domain.name}`, '_blank', 'noopener,noreferrer')}
                      title="Abrir sitio"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => {
                        if (!pleskPanelBase) return;
                        const type = domain.pleskOverviewType ?? 'domain';
                        window.open(`${pleskPanelBase}/smb/web/overview/id/${domain.id}/type/${type}`, '_blank', 'noopener,noreferrer');
                      }}
                      disabled={!pleskPanelBase}
                      title="Configurar"
                    >
                      <Settings className="h-4 w-4" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-popover border-border">
                        <DropdownMenuItem
                          className="gap-2 cursor-pointer"
                          onSelect={() => window.open(`https://${domain.name}`, '_blank', 'noopener,noreferrer')}
                        >
                          <ExternalLink className="h-4 w-4" />
                          Abrir sitio
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="gap-2 cursor-pointer"
                          onSelect={() => {
                            if (!pleskPanelBase) return;
                            const type = domain.pleskOverviewType ?? 'domain';
                            window.open(`${pleskPanelBase}/smb/web/overview/id/${domain.id}/type/${type}`, '_blank', 'noopener,noreferrer');
                          }}
                          disabled={!pleskPanelBase}
                        >
                          <Settings className="h-4 w-4" />
                          Configurar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="gap-2 cursor-pointer"
                          onSelect={() =>
                            pleskPanelBase &&
                            window.open(
                              `${pleskPanelBase}/modules/sslit/index.php/index/certificate/id/${domain.id}`,
                              '_blank',
                              'noopener,noreferrer'
                            )
                          }
                          disabled={!pleskPanelBase}
                        >
                          <Shield className="h-4 w-4" />
                          Renovar SSL
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
