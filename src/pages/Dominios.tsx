import { useSearchParams } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { DomainCard } from '@/components/dashboard/DomainCard';
import { DomainsTable } from '@/components/dashboard/DomainsTable';
import { mockDomains } from '@/data/mockData';
import { useDomains, useForceMockData } from '@/api/queries';
import { LayoutGrid, List, Loader2, Search } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { useState, useMemo, useEffect } from 'react';

export default function Dominios() {
  const [searchParams, setSearchParams] = useSearchParams();
  const qFromUrl = searchParams.get('q') ?? '';
  const [search, setSearch] = useState(qFromUrl);

  const forceMock = useForceMockData();
  const { data: domains, isLoading: domainsLoading, isError: domainsError, error: domainsErrorObj } = useDomains();

  useEffect(() => {
    setSearch(qFromUrl);
  }, [qFromUrl]);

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
    if (!search.trim()) return allDomains;
    const q = search.trim().toLowerCase();
    return allDomains.filter(
      (d) =>
        d.name?.toLowerCase().includes(q) ||
        String(d.ip).toLowerCase().includes(q) ||
        d.id?.toLowerCase().includes(q)
    );
  }, [allDomains, search]);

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

        {/* Search + View Toggle */}
        <div className="flex flex-col sm:flex-row gap-4 sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Buscar dominio..."
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-9 bg-secondary/50"
            />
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
                  {search ? 'No hay dominios que coincidan con la búsqueda.' : 'No hay dominios.'}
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
                  {search ? 'No hay dominios que coincidan con la búsqueda.' : 'No hay dominios.'}
                </div>
              ) : (
                <DomainsTable domains={displayDomains} />
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Results count */}
        {!domainsLoading && displayDomains.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {search
              ? `${displayDomains.length} de ${allDomains.length} dominios`
              : `${displayDomains.length} dominios`}
          </p>
        )}
      </div>
    </DashboardLayout>
  );
}
