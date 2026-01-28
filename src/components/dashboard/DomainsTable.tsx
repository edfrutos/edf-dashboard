import { Domain } from '@/types/domain';
import { StatusBadge } from './StatusBadge';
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
import { ExternalLink, Settings, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface DomainsTableProps {
  domains: Domain[];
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

export function DomainsTable({ domains }: DomainsTableProps) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            <TableHead className="text-muted-foreground">Dominio</TableHead>
            <TableHead className="text-muted-foreground">Estado</TableHead>
            <TableHead className="text-muted-foreground">SSL</TableHead>
            <TableHead className="text-muted-foreground">Expira Dominio</TableHead>
            <TableHead className="text-muted-foreground">Disco</TableHead>
            <TableHead className="text-muted-foreground">Ancho de banda</TableHead>
            <TableHead className="text-muted-foreground text-right">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {domains.map((domain) => {
            const diskPercentage = (domain.diskUsage / domain.diskQuota) * 100;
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
                    <Progress value={diskPercentage} className="h-1.5" />
                    <p className="font-mono text-xs text-muted-foreground">
                      {(domain.diskUsage / 1000).toFixed(1)} GB
                    </p>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-sm text-primary">
                  {domain.bandwidth} GB
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <Settings className="h-4 w-4" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-popover border-border">
                        <DropdownMenuItem>Ver detalles</DropdownMenuItem>
                        <DropdownMenuItem>Renovar SSL</DropdownMenuItem>
                        <DropdownMenuItem>Renovar dominio</DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive">Eliminar</DropdownMenuItem>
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
