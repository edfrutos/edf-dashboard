import { NavLink, useLocation } from 'react-router-dom';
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useServerStats } from '@/api/queries';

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

export function Sidebar() {
  const location = useLocation();
  const { data: serverStats } = useServerStats();
  const hostname = serverStats?.hostname || 'srv-plesk-01.ejemplo.es';

  return (
    <aside className="fixed left-0 top-0 z-40 h-screen w-64 bg-sidebar border-r border-sidebar-border">
      <div className="flex h-full flex-col">
        {/* Logo */}
        <div className="flex h-16 items-center gap-3 px-6 border-b border-sidebar-border">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
            <Terminal className="h-5 w-5 text-primary-foreground" />
          </div>
          <div>
            <h1 className="font-semibold text-sidebar-foreground">PleskAdmin</h1>
            <p className="text-xs text-muted-foreground">Panel de Control</p>
          </div>
        </div>

        {/* Add Domain Button */}
        <div className="px-4 py-4">
          <Button className="w-full gap-2 bg-primary hover:bg-primary/90">
            <Plus className="h-4 w-4" />
            Añadir Dominio
          </Button>
        </div>

        {/* Main Navigation */}
        <nav className="flex-1 space-y-1 px-3">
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
    </aside>
  );
}
