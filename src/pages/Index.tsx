import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { ServerStatus } from '@/components/dashboard/ServerStatus';
import { DomainCard } from '@/components/dashboard/DomainCard';
import { DomainsTable } from '@/components/dashboard/DomainsTable';
import { mockDomains, mockServerStats } from '@/data/mockData';
import { useDomains, useServerStats, useForceMockData } from '@/api/queries';
import { Globe, Shield, AlertTriangle, Activity, LayoutGrid, List, Loader2 } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatGb } from '@/lib/format';

export default function Index() {
  const forceMock = useForceMockData();
  const { data: domains, isLoading: domainsLoading, isError: domainsError, error: domainsErrorObj } = useDomains();
  const { data: serverStats, isLoading: serverLoading, isError: serverError, error: serverErrorObj } = useServerStats();

  const rawDomains = forceMock ? mockDomains : (domainsError ? mockDomains : (Array.isArray(domains) ? domains : mockDomains));
  const seenIds = new Set<string>();
  const displayDomains = rawDomains.filter((d) => {
    if (!d || typeof d.name !== 'string') return false;
    if (typeof d.id !== 'string' || d.id.trim() === '') return false;
    if (seenIds.has(d.id)) return false;
    seenIds.add(d.id);
    return true;
  });
  const displayStats = forceMock ? mockServerStats : (serverError ? mockServerStats : (serverStats ?? mockServerStats));

  const activeDomains = displayDomains.filter(d => d.status === 'active').length;
  const sslExpiring = displayDomains.filter(d => d.sslStatus === 'expiring' || d.sslStatus === 'expired' || d.sslStatus === 'untrusted').length;
  // Las filas con sharedStats repiten el tráfico de su suscripción padre: contarlo una sola vez.
  // (El dominio principal tiene id === subscriptionId, así que comparte clave con sus subdominios.)
  const bandwidthBySubscription = new Map<string, number>();
  for (const d of displayDomains) {
    const key = d.sharedStats && d.subscriptionId ? d.subscriptionId : d.id;
    if (!bandwidthBySubscription.has(key)) bandwidthBySubscription.set(key, Number(d?.bandwidth) || 0);
  }
  const totalBandwidth = [...bandwidthBySubscription.values()].reduce((acc, v) => acc + v, 0);
  const isLoading = domainsLoading || serverLoading;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
            <p className="text-muted-foreground">
              Resumen de todos tus dominios y estado del servidor
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span className="status-dot status-dot-active" />
            )}
            <span title={domainsErrorObj?.message || serverErrorObj?.message || ''}>
              {forceMock || domainsError || serverError
                ? 'Usando datos de ejemplo (API no disponible)'
                : displayStats.metricsAvailable === false
                  ? 'Datos en vivo desde Plesk (sin métricas del servidor)'
                  : 'Datos en vivo desde Plesk'}
            </span>
            {(domainsError || serverError) && (domainsErrorObj?.message || serverErrorObj?.message) && (
              <span className="text-xs text-muted-foreground"> — pasa el ratón sobre el texto para ver el error</span>
            )}
            {forceMock && (
              <button
                type="button"
                onClick={() => {
                  sessionStorage.removeItem('useMockData');
                  window.location.reload();
                }}
                className="text-primary hover:underline text-sm ml-1"
              >
                Conectar a API
              </button>
            )}
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatsCard
            title="Dominios Totales"
            value={displayDomains.length}
            subtitle={`${activeDomains} activos`}
            icon={Globe}
            variant="default"
          />
          <StatsCard
            title="Certificados SSL"
            value={displayDomains.filter(d => d.sslStatus === 'valid').length}
            subtitle="válidos"
            icon={Shield}
            variant="success"
          />
          <StatsCard
            title="Alertas SSL"
            value={sslExpiring}
            subtitle="requieren atención"
            icon={AlertTriangle}
            variant={sslExpiring > 0 ? 'warning' : 'success'}
          />
          <StatsCard
            title="Ancho de Banda"
            value={formatGb(totalBandwidth)}
            subtitle="este mes"
            icon={Activity}
            variant="default"
          />
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Domains Section */}
          <div className="lg:col-span-2 space-y-4">
            <Tabs defaultValue="cards" className="w-full">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-foreground">Dominios</h2>
                <TabsList className="bg-secondary">
                  <TabsTrigger value="cards" className="gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                    <LayoutGrid className="h-4 w-4" />
                    Tarjetas
                  </TabsTrigger>
                  <TabsTrigger value="table" className="gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                    <List className="h-4 w-4" />
                    Tabla
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="cards" className="mt-0">
                {domainsLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {displayDomains.map((domain) => (
                      <DomainCard key={domain.id} domain={domain} />
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="table" className="mt-0">
                {domainsLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <DomainsTable domains={displayDomains} />
                )}
              </TabsContent>
            </Tabs>
          </div>

          {/* Server Status */}
          <div className="space-y-4">
            {serverLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <ServerStatus stats={displayStats} />
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
