import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { DomainCard } from '@/components/dashboard/DomainCard';
import { StatusBadge } from '@/components/dashboard/StatusBadge';
import { mockDomains } from '@/data/mockData';
import { useDomains, useForceMockData, useConfig } from '@/api/queries';
import { Shield, ShieldCheck, ShieldAlert, ShieldX, ShieldOff, ShieldQuestion, ShieldEllipsis, LayoutGrid, List, Loader2, Search } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { Domain, SSLStatus } from '@/types/domain';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';

const NO_DATO = 'N/D';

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

const SSL_FILTERS: { value: SSLStatus | 'all'; label: string; icon: typeof Shield }[] = [
  { value: 'all', label: 'Todos', icon: Shield },
  { value: 'valid', label: 'Certificados válidos', icon: ShieldCheck },
  { value: 'expiring', label: 'Por vencer', icon: ShieldAlert },
  { value: 'expired', label: 'Vencidos', icon: ShieldX },
  { value: 'untrusted', label: 'No confiables', icon: ShieldQuestion },
  { value: 'unknown', label: 'Comprobación fallida', icon: ShieldEllipsis },
  { value: 'none', label: 'Sin certificado', icon: ShieldOff },
];

interface SSLCertificatesTableProps {
  domains: Domain[];
}

function SSLCertificatesTable({ domains }: SSLCertificatesTableProps) {
  const { data: config } = useConfig();
  const pleskPanelBase = config?.pleskPanelBase ?? null;

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            <TableHead className="text-muted-foreground">Dominio</TableHead>
            <TableHead className="text-muted-foreground">Estado SSL</TableHead>
            <TableHead className="text-muted-foreground">Expira</TableHead>
            <TableHead className="text-muted-foreground">Días restantes</TableHead>
            <TableHead className="text-muted-foreground text-right">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {domains.map((domain) => {
            const daysLeft = getDaysUntil(domain.sslExpiry);
            return (
              <TableRow key={domain.id} className="border-border hover:bg-secondary/30">
                <TableCell>
                  <div>
                    <p className="font-mono font-medium text-foreground">{domain.name}</p>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge
                    status={domain.sslStatus}
                    type="ssl"
                    title={
                      domain.sslError
                        ? domain.sslStatus === 'unknown'
                          ? `No se pudo comprobar el certificado: ${domain.sslError}`
                          : `Error de validación TLS: ${domain.sslError}`
                        : undefined
                    }
                  />
                </TableCell>
                <TableCell className="font-mono text-sm">
                  {formatDate(domain.sslExpiry)}
                </TableCell>
                <TableCell>
                  {domain.sslStatus === 'none' || domain.sslStatus === 'unknown' ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span
                      className={
                        daysLeft < 0
                          ? 'text-destructive font-medium'
                          : daysLeft <= 30
                            ? 'text-warning font-medium'
                            : 'text-muted-foreground'
                      }
                    >
                      {daysLeft < 0 ? 'Vencido' : daysLeft === 0 ? 'Hoy' : `${daysLeft} días`}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {(domain.sslStatus === 'expiring' ||
                    domain.sslStatus === 'expired' ||
                    domain.sslStatus === 'untrusted' ||
                    domain.sslStatus === 'none') && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!pleskPanelBase}
                      onClick={() =>
                        pleskPanelBase &&
                        window.open(
                          `${pleskPanelBase}/modules/sslit/index.php/index/certificate/id/${domain.id}`,
                          '_blank',
                          'noopener,noreferrer'
                        )
                      }
                      title={!pleskPanelBase ? 'Configura PLESK_PUBLIC_URL en el servidor' : 'Abrir gestión SSL en Plesk'}
                    >
                      Renovar SSL
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export default function SSL() {
  const forceMock = useForceMockData();
  const { data: domains, isLoading: domainsLoading, isError: domainsError, error: domainsErrorObj } = useDomains();
  // ?q= llega desde las alertas de la campana: abre la lista ya filtrada por ese dominio.
  const [searchParams] = useSearchParams();
  const qFromUrl = searchParams.get('q') ?? '';
  const [search, setSearch] = useState(qFromUrl);
  const [prevQ, setPrevQ] = useState(qFromUrl);
  if (qFromUrl !== prevQ) {
    setPrevQ(qFromUrl);
    setSearch(qFromUrl);
  }
  const [sslFilter, setSslFilter] = useState<SSLStatus | 'all'>('all');

  const rawDomains = forceMock ? mockDomains : (domainsError ? mockDomains : (Array.isArray(domains) ? domains : mockDomains));
  const seenIds = new Set<string>();
  const allDomains = rawDomains.filter((d) => {
    if (!d || typeof d.name !== 'string') return false;
    if (typeof d.id !== 'string' || d.id.trim() === '') return false;
    if (seenIds.has(d.id)) return false;
    seenIds.add(d.id);
    return true;
  });

  const displayDomains = useMemo(() => {
    let list = allDomains;
    if (sslFilter !== 'all') {
      list = list.filter((d) => d.sslStatus === sslFilter);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          d.name?.toLowerCase().includes(q) ||
          String(d.ip).toLowerCase().includes(q) ||
          d.id?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [allDomains, sslFilter, search]);

  const stats = useMemo(() => ({
    valid: allDomains.filter((d) => d.sslStatus === 'valid').length,
    expiring: allDomains.filter((d) => d.sslStatus === 'expiring').length,
    expired: allDomains.filter((d) => d.sslStatus === 'expired').length,
    untrusted: allDomains.filter((d) => d.sslStatus === 'untrusted').length,
    none: allDomains.filter((d) => d.sslStatus === 'none').length,
  }), [allDomains]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">SSL / TLS</h1>
            <p className="text-muted-foreground">
              Gestión de certificados por dominio
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {domainsLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span className="status-dot status-dot-active" />
            )}
            <span title={domainsErrorObj?.message || ''}>
              {forceMock || domainsError
                ? 'Usando datos de ejemplo (API no disponible)'
                : 'Datos en vivo desde Plesk'}
            </span>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          <div
            className="rounded-lg border border-border bg-card p-4 cursor-pointer transition-colors hover:bg-secondary/30"
            onClick={() => setSslFilter(sslFilter === 'valid' ? 'all' : 'valid')}
          >
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <ShieldCheck className="h-4 w-4" />
              <span className="text-sm">Certificados válidos</span>
            </div>
            <p className="text-2xl font-bold text-success">{stats.valid}</p>
          </div>
          <div
            className="rounded-lg border border-border bg-card p-4 cursor-pointer transition-colors hover:bg-secondary/30"
            onClick={() => setSslFilter(sslFilter === 'expiring' ? 'all' : 'expiring')}
          >
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <ShieldAlert className="h-4 w-4" />
              <span className="text-sm">Por vencer</span>
            </div>
            <p className="text-2xl font-bold text-warning">{stats.expiring}</p>
          </div>
          <div
            className="rounded-lg border border-border bg-card p-4 cursor-pointer transition-colors hover:bg-secondary/30"
            onClick={() => setSslFilter(sslFilter === 'expired' ? 'all' : 'expired')}
          >
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <ShieldX className="h-4 w-4" />
              <span className="text-sm">Vencidos</span>
            </div>
            <p className="text-2xl font-bold text-destructive">{stats.expired}</p>
          </div>
          <div
            className="rounded-lg border border-border bg-card p-4 cursor-pointer transition-colors hover:bg-secondary/30"
            onClick={() => setSslFilter(sslFilter === 'untrusted' ? 'all' : 'untrusted')}
          >
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <ShieldQuestion className="h-4 w-4" />
              <span className="text-sm">No confiables</span>
            </div>
            <p className="text-2xl font-bold text-destructive">{stats.untrusted}</p>
          </div>
          <div
            className="rounded-lg border border-border bg-card p-4 cursor-pointer transition-colors hover:bg-secondary/30"
            onClick={() => setSslFilter(sslFilter === 'none' ? 'all' : 'none')}
          >
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <ShieldOff className="h-4 w-4" />
              <span className="text-sm">Sin certificado</span>
            </div>
            <p className="text-2xl font-bold text-muted-foreground">{stats.none}</p>
          </div>
        </div>

        {/* Filter pills */}
        <div className="flex flex-wrap gap-2">
          {SSL_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setSslFilter(f.value)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                sslFilter === f.value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary text-muted-foreground hover:bg-secondary/80'
              }`}
            >
              <f.icon className="h-4 w-4" />
              {f.label}
            </button>
          ))}
        </div>

        {/* Search + View Toggle */}
        <div className="flex flex-col sm:flex-row gap-4 sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Buscar dominio..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-secondary/50"
            />
          </div>
          <Tabs defaultValue="cards" className="w-full sm:w-auto">
            <TabsList className="bg-secondary w-full sm:w-auto">
              <TabsTrigger
                value="cards"
                className="gap-1.5 flex-1 sm:flex-initial data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                <LayoutGrid className="h-4 w-4" />
                Tarjetas
              </TabsTrigger>
              <TabsTrigger
                value="table"
                className="gap-1.5 flex-1 sm:flex-initial data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                <List className="h-4 w-4" />
                Tabla
              </TabsTrigger>
            </TabsList>

            <TabsContent value="cards" className="mt-4">
              {domainsLoading ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : displayDomains.length === 0 ? (
                <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
                  {search || sslFilter !== 'all'
                    ? 'No hay dominios que coincidan con los filtros.'
                    : 'No hay dominios.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {displayDomains.map((domain) => (
                    <DomainCard key={domain.id} domain={domain} />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="table" className="mt-4">
              {domainsLoading ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : displayDomains.length === 0 ? (
                <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
                  {search || sslFilter !== 'all'
                    ? 'No hay dominios que coincidan con los filtros.'
                    : 'No hay dominios.'}
                </div>
              ) : (
                <SSLCertificatesTable domains={displayDomains} />
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Results count */}
        {!domainsLoading && displayDomains.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {search || sslFilter !== 'all'
              ? `${displayDomains.length} de ${allDomains.length} dominios`
              : `${displayDomains.length} dominios`}
          </p>
        )}
      </div>
    </DashboardLayout>
  );
}
