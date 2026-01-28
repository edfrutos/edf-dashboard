import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { ServerStatus } from '@/components/dashboard/ServerStatus';
import { DomainCard } from '@/components/dashboard/DomainCard';
import { DomainsTable } from '@/components/dashboard/DomainsTable';
import { mockDomains, mockServerStats } from '@/data/mockData';
import { Globe, Shield, AlertTriangle, Activity, LayoutGrid, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function Index() {
  const activeDomains = mockDomains.filter(d => d.status === 'active').length;
  const sslExpiring = mockDomains.filter(d => d.sslStatus === 'expiring' || d.sslStatus === 'expired').length;
  const totalBandwidth = mockDomains.reduce((acc, d) => acc + d.bandwidth, 0);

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
            <span className="status-dot status-dot-active" />
            <span>Última actualización: hace 5 min</span>
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatsCard
            title="Dominios Totales"
            value={mockDomains.length}
            subtitle={`${activeDomains} activos`}
            icon={Globe}
            variant="default"
          />
          <StatsCard
            title="Certificados SSL"
            value={mockDomains.filter(d => d.sslStatus === 'valid').length}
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
            value={`${totalBandwidth.toFixed(1)} GB`}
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
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {mockDomains.map((domain) => (
                    <DomainCard key={domain.id} domain={domain} />
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="table" className="mt-0">
                <DomainsTable domains={mockDomains} />
              </TabsContent>
            </Tabs>
          </div>

          {/* Server Status */}
          <div className="space-y-4">
            <ServerStatus stats={mockServerStats} />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
