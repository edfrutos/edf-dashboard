import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { ServerStatus } from '@/components/dashboard/ServerStatus';
import { mockServerStats } from '@/data/mockData';
import { useServerStats, useForceMockData } from '@/api/queries';
import { Loader2 } from 'lucide-react';

export default function Servidor() {
  const forceMock = useForceMockData();
  const { data: serverStats, isLoading, isError, error: errorObj } = useServerStats();
  const displayStats = forceMock ? mockServerStats : (isError ? mockServerStats : (serverStats ?? mockServerStats));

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
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span className="status-dot status-dot-active" />
            )}
            <span title={errorObj?.message || ''}>
              {forceMock || isError
                ? 'Usando datos de ejemplo (API no disponible)'
                : displayStats.metricsAvailable === false
                  ? 'Datos parciales: Plesk no devolvió métricas de CPU, RAM ni disco'
                  : 'Datos en vivo desde Plesk'}
            </span>
          </div>
        </div>

        <div className="max-w-2xl">
          <ServerStatus stats={displayStats} />
        </div>
      </div>
    </DashboardLayout>
  );
}
