import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  Globe,
  Shield,
  Server,
  Settings,
  HelpCircle,
  Terminal,
  Plus,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ServerSelector } from './ServerSelector';
import { useServerStats, useConfig } from '@/api/queries';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog';

const navigation = [
  { name: 'Dashboard', href: '/', icon: LayoutDashboard },
  { name: 'Dominios', href: '/dominios', icon: Globe },
  { name: 'SSL/TLS', href: '/ssl', icon: Shield },
  { name: 'Servidor', href: '/servidor', icon: Server },
];

const secondaryNav = [
  { name: 'Configuración', href: '/configuracion', icon: Settings },
  { name: 'Ayuda', href: '/ayuda', icon: HelpCircle },
];

/** Contenido del menú: lo comparten la barra fija (pantallas anchas) y el panel deslizante (móvil y tableta) */
export function SidebarContent() {
  const location = useLocation();
  const { data: serverStats } = useServerStats();
  const { data: config } = useConfig();
  const hostname = serverStats?.hostname || 'srv-plesk-01.ejemplo.es';
  const pleskPanelBase = config?.pleskPanelBase ?? null;
  const sshCommand = config?.sshHost ? `ssh root@${config.sshHost}` : null;
  const pleskSshTerminalUrl = pleskPanelBase ? `${pleskPanelBase}/modules/ssh-terminal/` : null;
  const [copied, setCopied] = useState(false);

  const handleCopySsh = async () => {
    if (!sshCommand) return;
    try {
      await navigator.clipboard.writeText(sshCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Logo + SSH */}
      <div className="flex h-16 items-center gap-3 border-b border-sidebar-border px-4">
        <img src="/logo.png" alt="" width={36} height={36} className="h-9 w-9 shrink-0 object-contain" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-sidebar-foreground">EDF Dashboard</p>
          <p className="text-xs text-muted-foreground">Panel de Control</p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            {/* En el menú móvil deja sitio al botón de cerrar */}
            <Button
              variant="ghost"
              size="icon"
              className="mr-6 h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground lg:mr-0"
              title="Conectar por SSH"
            >
              <Terminal className="h-5 w-5" />
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md bg-card border-border">
            <DialogHeader>
              <DialogTitle>Terminal SSH</DialogTitle>
              <DialogDescription>
                Conéctate al servidor por SSH con tu clave o la contraseña de root. Si entras con otro usuario, cámbialo en el comando.
              </DialogDescription>
            </DialogHeader>
            {pleskSshTerminalUrl && (
              <Button asChild className="w-full gap-2">
                <a href={pleskSshTerminalUrl} target="_blank" rel="noopener noreferrer">
                  <Terminal className="h-4 w-4" />
                  Abrir terminal web de Plesk
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
            )}
            {sshCommand ? (
              <>
                <div className="flex items-center gap-2 rounded-lg bg-secondary/50 p-3 font-mono text-sm">
                  <code className="flex-1 break-all">{sshCommand}</code>
                  <Button variant="outline" size="icon" onClick={handleCopySsh} className="shrink-0">
                    {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {pleskSshTerminalUrl ? 'O copia el comando para usar tu terminal local.' : 'Copia el comando y ejecútalo en tu terminal local.'}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Falta la dirección pública del servidor: añade <code className="font-mono text-foreground">PLESK_PUBLIC_URL</code> al{' '}
                <code className="font-mono text-foreground">.env</code> y reinicia el panel.
              </p>
            )}
          </DialogContent>
        </Dialog>
      </div>

      <ServerSelector />

      {/* Add Domain Button */}
      <div className="px-4 py-4">
        {pleskPanelBase ? (
          <Button asChild className="w-full gap-2 bg-primary hover:bg-primary/90">
            <a href={`${pleskPanelBase}/admin/domain/list`} target="_blank" rel="noopener noreferrer">
              <Plus className="h-4 w-4" />
              Añadir Dominio
            </a>
          </Button>
        ) : (
          <Button className="w-full gap-2 bg-primary hover:bg-primary/90" disabled title="Configura PLESK_PUBLIC_URL en el servidor">
            <Plus className="h-4 w-4" />
            Añadir Dominio
          </Button>
        )}
      </div>

      {/* Main Navigation */}
      <nav aria-label="Principal" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3">
        {navigation.map((item) => {
          const isActive = location.pathname === item.href;
          return (
            <NavLink
              key={item.name}
              to={item.href}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-sidebar-accent text-sidebar-primary'
                  : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
              )}
            >
              <item.icon className={cn('h-5 w-5', isActive && 'text-sidebar-primary')} />
              {item.name}
            </NavLink>
          );
        })}
      </nav>

      {/* Secondary Navigation */}
      <div className="border-t border-sidebar-border px-3 py-4 space-y-1">
        {secondaryNav.map((item) => {
          const isActive = location.pathname === item.href;
          return (
            <NavLink
              key={item.name}
              to={item.href}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-sidebar-accent text-sidebar-primary'
                  : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
              )}
            >
              <item.icon className="h-5 w-5" />
              {item.name}
            </NavLink>
          );
        })}
      </div>

      {/* Server Status Mini */}
      <div className="border-t border-sidebar-border p-4">
        <div className="rounded-lg bg-sidebar-accent p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-muted-foreground">Estado del servidor</span>
            <span className="status-dot status-dot-active animate-pulse-glow" />
          </div>
          <p className="font-mono text-xs text-sidebar-foreground truncate" title={hostname}>
            {hostname}
          </p>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  return (
    <aside className="fixed left-0 top-0 z-40 hidden h-screen w-64 border-r border-sidebar-border bg-sidebar lg:block">
      <SidebarContent />
    </aside>
  );
}
