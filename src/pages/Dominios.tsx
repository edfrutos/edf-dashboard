import { useSearchParams } from 'react-router';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { DomainCard } from '@/components/dashboard/DomainCard';
import { DomainsTable } from '@/components/dashboard/DomainsTable';
import { mockDomains } from '@/data/mockData';
import { useDomains, useForceMockData } from '@/api/queries';
import { Download, LayoutGrid, List, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useState, useMemo } from 'react';
import type { Domain, DomainStatus, SSLStatus } from '@/types/domain';
import { sortDomains, type DomainSort } from '@/lib/domainSort';
import { downloadCsv } from '@/lib/csv';
import { domainsCsvFilename, domainsToCsv } from '@/lib/domainsCsv';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';

const PAGE_SIZE = 20;

const FILTER_ESTADO: { value: 'all' | DomainStatus; label: string }[] = [
  { value: 'all', label: 'Todos los estados' },
  { value: 'active', label: 'Activo' },
  { value: 'inactive', label: 'Inactivo' },
  { value: 'expired', label: 'Expirado' },
  { value: 'pending', label: 'Pendiente' },
];

const FILTER_SSL: { value: 'all' | SSLStatus; label: string }[] = [
  { value: 'all', label: 'Todos los SSL' },
  { value: 'valid', label: 'Certificado válido' },
  { value: 'expiring', label: 'Próximo a vencer' },
  { value: 'expired', label: 'Certificado vencido' },
  { value: 'untrusted', label: 'No confiable' },
  { value: 'unknown', label: 'Comprobación fallida' },
  { value: 'none', label: 'Sin certificado' },
];

const FILTER_SUBDOMINIOS: { value: 'all' | 'subdomain' | 'main'; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'subdomain', label: 'Solo subdominios' },
  { value: 'main', label: 'Solo principales' },
];

export default function Dominios() {
  const [searchParams, setSearchParams] = useSearchParams();
  const qFromUrl = searchParams.get('q') ?? '';
  const [search, setSearch] = useState(qFromUrl);
  const [filterEstado, setFilterEstado] = useState<'all' | DomainStatus>('all');
  const [filterSSL, setFilterSSL] = useState<'all' | SSLStatus>('all');
  const [filterSubdominios, setFilterSubdominios] = useState<'all' | 'subdomain' | 'main'>('all');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<DomainSort>({ column: 'name', direction: 'asc' });

  const forceMock = useForceMockData();
  const { data: domains, isLoading: domainsLoading, isError: domainsError, error: domainsErrorObj } = useDomains();

  // Si cambia ?q en la URL (búsqueda del encabezado, atrás/adelante), el filtro se sincroniza.
  // Se ajusta durante el render en lugar de con un efecto (evita un render extra).
  const [prevQ, setPrevQ] = useState(qFromUrl);
  if (qFromUrl !== prevQ) {
    setPrevQ(qFromUrl);
    setSearch(qFromUrl);
  }

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (value.trim()) {
      setSearchParams({ q: value.trim() }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const rawDomains = useMemo(
    () =>
      forceMock ? mockDomains : (domainsError ? mockDomains : (Array.isArray(domains) ? domains : mockDomains)),
    [forceMock, domainsError, domains]
  );

  const allDomains = useMemo(() => {
    const seenIds = new Set<string>();
    return rawDomains.filter((d) => {
      if (!d || typeof d.name !== 'string') return false;
      if (typeof d.id !== 'string' || d.id.trim() === '') return false;
      if (seenIds.has(d.id)) return false;
      seenIds.add(d.id);
      return true;
    });
  }, [rawDomains]);

  const displayDomains = useMemo(() => {
    let list = allDomains;

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          d.name?.toLowerCase().includes(q) ||
          String(d.ip).toLowerCase().includes(q) ||
          d.id?.toLowerCase().includes(q)
      );
    }

    if (filterEstado !== 'all') {
      list = list.filter((d) => d.status === filterEstado);
    }
    if (filterSSL !== 'all') {
      list = list.filter((d) => d.sslStatus === filterSSL);
    }
    if (filterSubdominios === 'subdomain') {
      list = list.filter((d) => d.isSubdomain === true);
    } else if (filterSubdominios === 'main') {
      list = list.filter((d) => !d.isSubdomain);
    }

    // Ordenar el conjunto filtrado completo antes de paginar
    return sortDomains(list, sort);
  }, [allDomains, search, filterEstado, filterSSL, filterSubdominios, sort]);

  const totalPages = Math.max(1, Math.ceil(displayDomains.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const paginatedDomains = useMemo(
    () => displayDomains.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [displayDomains, safePage]
  );

  // Volver a la página 1 cuando cambian los filtros, la búsqueda, el orden o el número de resultados.
  const resetKey = JSON.stringify([displayDomains.length, filterEstado, filterSSL, filterSubdominios, search, sort]);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setPage(1);
  }

  const hasActiveFilters = filterEstado !== 'all' || filterSSL !== 'all' || filterSubdominios !== 'all';
  const usingSampleData = forceMock || domainsError;

  // Exporta lo que se ve: búsqueda, filtros y orden aplicados, todas las páginas
  const handleExport = () => {
    if (displayDomains.length === 0) return;
    downloadCsv(domainsCsvFilename(new Date(), usingSampleData), domainsToCsv(displayDomains));
    const n = displayDomains.length;
    toast.success(`${n} ${n === 1 ? 'dominio exportado' : 'dominios exportados'} a CSV`, {
      description: usingSampleData ? 'Son datos de ejemplo: la API de Plesk no está disponible.' : undefined,
    });
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Dominios</h1>
            <p className="text-muted-foreground">
              Gestiona y visualiza todos tus dominios
            </p>
          </div>
          <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {domainsLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span className="status-dot status-dot-active" />
            )}
            <span title={domainsErrorObj?.message || ''}>
              {usingSampleData
                ? 'Usando datos de ejemplo (API no disponible)'
                : 'Datos en vivo desde Plesk'}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={handleExport}
            disabled={domainsLoading || displayDomains.length === 0}
            title={hasActiveFilters || search.trim() ? 'Exporta los dominios filtrados (todas las páginas)' : 'Exporta todos los dominios'}
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Button>
          </div>
        </div>

        {/* Search + Filters + View Toggle */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-4 sm:items-center sm:justify-between">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Buscar dominio..."
                aria-label="Buscar dominio"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="pl-9 bg-secondary/50"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Select value={filterEstado} onValueChange={(v) => setFilterEstado(v as 'all' | DomainStatus)}>
                <SelectTrigger className="w-[160px] h-9 bg-secondary/50">
                  <SelectValue placeholder="Estado" />
                </SelectTrigger>
                <SelectContent>
                  {FILTER_ESTADO.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={filterSSL} onValueChange={(v) => setFilterSSL(v as 'all' | SSLStatus)}>
                <SelectTrigger className="w-[160px] h-9 bg-secondary/50">
                  <SelectValue placeholder="SSL" />
                </SelectTrigger>
                <SelectContent>
                  {FILTER_SSL.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={filterSubdominios} onValueChange={(v) => setFilterSubdominios(v as 'all' | 'subdomain' | 'main')}>
                <SelectTrigger className="w-[140px] h-9 bg-secondary/50">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  {FILTER_SUBDOMINIOS.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Tabs defaultValue="cards" className="w-full sm:w-auto">
            <TabsList className="bg-secondary w-full sm:w-auto">
              <TabsTrigger value="cards" className="gap-1.5 flex-1 sm:flex-initial data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <LayoutGrid className="h-4 w-4" />
                Tarjetas
              </TabsTrigger>
              <TabsTrigger value="table" className="gap-1.5 flex-1 sm:flex-initial data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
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
                  {search || hasActiveFilters ? 'No hay dominios que coincidan con la búsqueda o filtros.' : 'No hay dominios.'}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {paginatedDomains.map((domain) => (
                      <DomainCard key={domain.id} domain={domain} />
                    ))}
                  </div>
                  {totalPages > 1 && (
                    <Pagination>
                      <PaginationContent>
                        <PaginationItem>
                          <PaginationPrevious
                            href="#"
                            onClick={(e) => { e.preventDefault(); setPage((p) => Math.max(1, p - 1)); }}
                            className={safePage <= 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          />
                        </PaginationItem>
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                          .map((p, idx, arr) => (
                            <span key={p} className="flex items-center gap-1">
                              {idx > 0 && arr[idx - 1] !== p - 1 && (
                                <PaginationItem>
                                  <span className="px-2 text-muted-foreground">…</span>
                                </PaginationItem>
                              )}
                              <PaginationItem>
                                <Button
                                  variant={safePage === p ? 'outline' : 'ghost'}
                                  size="icon"
                                  className="h-9 w-9"
                                  onClick={() => setPage(p)}
                                >
                                  {p}
                                </Button>
                              </PaginationItem>
                            </span>
                          ))}
                        <PaginationItem>
                          <PaginationNext
                            href="#"
                            onClick={(e) => { e.preventDefault(); setPage((p) => Math.min(totalPages, p + 1)); }}
                            className={safePage >= totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          />
                        </PaginationItem>
                      </PaginationContent>
                    </Pagination>
                  )}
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
                  {search || hasActiveFilters ? 'No hay dominios que coincidan con la búsqueda o filtros.' : 'No hay dominios.'}
                </div>
              ) : (
                <div className="space-y-4">
                  <DomainsTable domains={paginatedDomains} sort={sort} onSortChange={setSort} />
                  {totalPages > 1 && (
                    <Pagination>
                      <PaginationContent>
                        <PaginationItem>
                          <PaginationPrevious
                            href="#"
                            onClick={(e) => { e.preventDefault(); setPage((p) => Math.max(1, p - 1)); }}
                            className={safePage <= 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          />
                        </PaginationItem>
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                          .map((p, idx, arr) => (
                            <span key={p} className="flex items-center gap-1">
                              {idx > 0 && arr[idx - 1] !== p - 1 && (
                                <PaginationItem>
                                  <span className="px-2 text-muted-foreground">…</span>
                                </PaginationItem>
                              )}
                              <PaginationItem>
                                <Button
                                  variant={safePage === p ? 'outline' : 'ghost'}
                                  size="icon"
                                  className="h-9 w-9"
                                  onClick={() => setPage(p)}
                                >
                                  {p}
                                </Button>
                              </PaginationItem>
                            </span>
                          ))}
                        <PaginationItem>
                          <PaginationNext
                            href="#"
                            onClick={(e) => { e.preventDefault(); setPage((p) => Math.min(totalPages, p + 1)); }}
                            className={safePage >= totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          />
                        </PaginationItem>
                      </PaginationContent>
                    </Pagination>
                  )}
                </div>
              )}
            </TabsContent>
          </Tabs>
          </div>
        </div>

        {/* Results count */}
        {!domainsLoading && displayDomains.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {totalPages > 1
              ? `Mostrando ${(safePage - 1) * PAGE_SIZE + 1}-${Math.min(safePage * PAGE_SIZE, displayDomains.length)} de ${displayDomains.length} dominios`
              : search || hasActiveFilters
                ? `${displayDomains.length} de ${allDomains.length} dominios`
                : `${displayDomains.length} dominios`}
          </p>
        )}
      </div>
    </DashboardLayout>
  );
}
