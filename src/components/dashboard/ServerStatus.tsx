import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ServerStats } from '@/types/domain';
import { Cpu, HardDrive, MemoryStick, Server, Clock, Terminal, Info } from 'lucide-react';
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
              ? 'Valor aproximado: se asumen 4 núcleos. Define PLESK_CPU_CORES en el .env del servidor (resultado de nproc por SSH).'
              : 'Carga media del último minuto dividida entre los núcleos del servidor (PLESK_CPU_CORES), según la API XML de Plesk.'}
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

        {/* Terminal Style Status */}
        <div className="p-3 rounded-lg bg-background border border-border">
          <div className="flex items-center gap-2 mb-2">
            <Terminal className="h-4 w-4 text-primary" />
            <span className="text-xs text-muted-foreground">Estado del sistema</span>
          </div>
          <div className="font-mono text-xs text-success">
            <span className="text-muted-foreground">$</span> systemctl status plesk
            <br />
            <span className="text-primary">●</span> plesk.service - Plesk Panel
            <br />
            <span className="ml-4">Loaded: loaded (/lib/systemd/system/plesk.service)</span>
            <br />
            <span className="ml-4">Active: <span className="text-success">active (running)</span></span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
