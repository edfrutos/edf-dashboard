import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ServerService, ServerStats } from '@/types/domain';
import { Cpu, HardDrive, MemoryStick, Server, Clock, Info, Activity } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ServerStatusProps {
  stats: ServerStats;
}

function UsageBar({ 
  label, 
  value, 
  max, 
  unit,
  icon: Icon,
  tooltip 
}: { 
  label: string; 
  value: number | null; 
  max: number | null; 
  unit: string;
  icon: React.ElementType;
  tooltip?: string;
}) {
  const hasData = value !== null && max !== null && max > 0;
  const percentage = hasData ? (value / max) * 100 : 0;
  const isWarning = hasData && percentage > 70;
  const isCritical = hasData && percentage > 90;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-muted-foreground" />
          <span className="text-muted-foreground">{label}</span>
          {tooltip && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3.5 w-3.5 text-muted-foreground cursor-help" aria-label="Más información" />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs">
                {tooltip}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <span className={cn(
          'font-mono font-medium',
          !hasData ? 'text-muted-foreground' : isCritical ? 'text-destructive' : isWarning ? 'text-warning' : 'text-foreground'
        )}>
          {hasData ? `${value}${unit} / ${max}${unit}` : 'N/D'}
        </span>
      </div>
      <Progress 
        value={percentage} 
        className={cn(
          'h-2',
          isCritical ? '[&>div]:bg-destructive' : isWarning ? '[&>div]:bg-warning' : '[&>div]:bg-primary'
        )}
      />
    </div>
  );
}

const SERVICE_STATE_LABEL: Record<string, string> = {
  running: 'en marcha',
  stopped: 'detenido',
};

function ServicesList({ services }: { services?: ServerService[] | null }) {
  // Los detenidos a propósito (expectedStopped) no cuentan como alerta ni en el total
  const monitored = services?.filter((s) => !s.expectedStopped) ?? [];
  const running = monitored.filter((s) => s.state === 'running').length;
  const unexpectedStopped = monitored.length - running;
  const disabled = (services?.length ?? 0) - monitored.length;

  return (
    <div className="p-3 rounded-lg bg-background border border-border">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" />
          <span className="text-xs text-muted-foreground">Servicios</span>
        </div>
        {services && services.length > 0 && (
          <span className={cn('text-xs font-mono', unexpectedStopped > 0 ? 'text-warning' : 'text-success')}>
            {running}/{monitored.length} en marcha
            {disabled > 0 && <span className="text-muted-foreground"> · {disabled} desactivado{disabled > 1 ? 's' : ''}</span>}
          </span>
        )}
      </div>
      {!services || services.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Estado de los servicios no disponible (requiere PLESK_USER y PLESK_PASSWORD para la XML API).
        </p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
          {services.map((service) => {
            const isRunning = service.state === 'running';
            const expected = !!service.expectedStopped;
            const label = SERVICE_STATE_LABEL[service.state] ?? service.state;
            return (
              <li key={service.id} className="flex items-center gap-2 text-xs min-w-0">
                <span
                  className={cn(
                    'h-2 w-2 shrink-0 rounded-full',
                    isRunning ? 'bg-success' : expected ? 'bg-muted-foreground/50' : 'bg-destructive'
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn('truncate', expected ? 'text-muted-foreground' : 'text-foreground')}
                  title={expected ? `${service.title}: detenido a propósito (PLESK_SERVICES_EXPECTED_STOPPED)` : service.title}
                >
                  {service.title}
                </span>
                <span
                  className={cn(
                    'ml-auto shrink-0 font-mono',
                    isRunning || expected ? 'text-muted-foreground' : 'text-destructive'
                  )}
                >
                  {expected ? `${label} (esperado)` : label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ServerStatus({ stats }: ServerStatusProps) {
  return (
    <Card className="bg-card border-border">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Server className="h-5 w-5 text-primary" />
          Estado del Servidor
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Server Info */}
        <div className="grid grid-cols-2 gap-4 p-4 rounded-lg bg-secondary/50 border border-border">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Hostname</p>
            <p className="font-mono text-sm text-foreground truncate">{stats.hostname}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Sistema Operativo</p>
            <p className="font-mono text-sm text-foreground">{stats.os}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Plesk</p>
            <p className="font-mono text-sm text-foreground">{stats.pleskVersion}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock className="h-3 w-3" /> Uptime
            </p>
            <p className={cn('font-mono text-sm', stats.uptime ? 'text-success' : 'text-muted-foreground')}>
              {stats.uptime || 'N/D'}
            </p>
          </div>
        </div>

        {/* Usage Bars */}
        <div className="space-y-4">
          <UsageBar 
            label="CPU" 
            value={stats.cpuUsage} 
            max={100} 
            unit="%" 
            icon={Cpu}
            tooltip={stats.cpuUsage === null
              ? 'Sin datos: configura PLESK_USER y PLESK_PASSWORD en el .env del servidor para obtener métricas vía XML API.'
              : stats.cpuUsageNote === 'estimated'
              ? 'Estimación a partir de la carga media del último minuto dividida entre PLESK_CPU_CORES (modo PLESK_CPU_FORMAT=load). No es la utilización exacta de CPU.'
              : 'Uso medio de CPU del último minuto, en %, según la API XML de Plesk.'}
          />
          <UsageBar 
            label="RAM" 
            value={stats.ramUsage} 
            max={stats.ramTotal} 
            unit=" GB" 
            icon={MemoryStick}
          />
          <UsageBar 
            label="Disco" 
            value={stats.diskUsage} 
            max={stats.diskTotal} 
            unit=" GB" 
            icon={HardDrive}
          />
        </div>

        {/* Estado real de los servicios (XML API: services_state) */}
        <ServicesList services={stats.services} />
      </CardContent>
    </Card>
  );
}
