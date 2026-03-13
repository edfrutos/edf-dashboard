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
  value: number; 
  max: number; 
  unit: string;
  icon: React.ElementType;
  tooltip?: string;
}) {
  const percentage = max > 0 ? (value / max) * 100 : 0;
  const isWarning = percentage > 70;
  const isCritical = percentage > 90;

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
          isCritical ? 'text-destructive' : isWarning ? 'text-warning' : 'text-foreground'
        )}>
          {value}{unit} / {max}{unit}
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
            <p className="font-mono text-sm text-success">{stats.uptime}</p>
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
            tooltip={stats.cpuUsageNote === 'estimated'
              ? 'Valor estimado: Plesk devolvió load average o formato no estándar. Para mayor precisión, define PLESK_CPU_CORES en el .env del servidor (ej: nproc en SSH).'
              : 'Porcentaje de uso de CPU según la API XML de Plesk (último minuto).'}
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
