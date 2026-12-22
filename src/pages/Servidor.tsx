import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { ServerStatus } from '@/components/dashboard/ServerStatus';
import { MetricsHistoryCard } from '@/components/dashboard/MetricsHistoryCard';
import { ActivityLogCard } from '@/components/dashboard/ActivityLogCard';
import { LogsCard } from '@/components/dashboard/LogsCard';
import { WordPressCard } from '@/components/dashboard/WordPressCard';
import { PluginsCard } from '@/components/dashboard/PluginsCard';
import { mockServerStats } from '@/data/mockData';
import { useServerStats, useForceMockData } from '@/api/queries';
import { Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadCsv } from '@/lib/csv';
import { serverCsvFilename, serverStatsToCsv } from '@/lib/serverCsv';

export default function Servidor() {
  const forceMock = useForceMockData();
  const { data: serverStats, isLoading, isError, error: errorObj } = useServerStats();
  const displayStats = forceMock ? mockServerStats : (isError ? mockServerStats : (serverStats ?? mockServerStats));
  const usingSampleData = forceMock || isError;

  const handleExport = () => {
    const now = new Date();
    downloadCsv(serverCsvFilename(now, usingSampleData), serverStatsToCsv(displayStats, now));
    toast.success('Métricas del servidor exportadas a CSV', {
      description: usingSampleData ? 'Son datos de ejemplo: la API de Plesk no está disponible.' : undefined,
    });
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Servidor</h1>
            <p className="text-muted-foreground">
              Estado y recursos del servidor Plesk
            </p>
          </div>
          <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span className="status-dot status-dot-active" />
            )}
            <span title={errorObj?.message || ''}>
              {usingSampleData
                ? 'Usando datos de ejemplo (API no disponible)'
                : displayStats.metricsAvailable === false
                  ? 'Datos parciales: Plesk no devolvió métricas de CPU, RAM ni disco'
                  : 'Datos en vivo desde Plesk'}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={handleExport}
            disabled={isLoading && !usingSampleData}
            title="Exporta una instantánea de las métricas y los servicios"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:items-start">
          <ServerStatus stats={displayStats} />
          <MetricsHistoryCard />
        </div>

        <WordPressCard />

        <PluginsCard />

        <ActivityLogCard />

        <LogsCard />
      </div>
    </DashboardLayout>
  );
}
