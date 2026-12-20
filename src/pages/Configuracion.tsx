import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useConfig, useClients } from '@/api/queries';
import { AlertsCard } from '@/components/dashboard/AlertsCard';
import { ServersCard } from '@/components/dashboard/ServersCard';
import {
  Users,
  UserPlus,
  ExternalLink,
  Loader2,
  Shield,
  UserCog,
  UserCheck,
  Database,
  Mail,
  FileText,
  Clock,
  Globe,
  Key,
} from 'lucide-react';

const serverSettings = [
  {
    icon: Shield,
    title: 'Seguridad',
    panelPath: '/modules/imunify360/?context=extNavButton_imunify360_1#/360/admin/dashboard?timeframe=30d',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/',
    items: [
      { label: 'Imunify 360', path: '/modules/imunify360/?context=extNavButton_imunify360_1#/360/admin/dashboard?timeframe=30d', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/' },
      { label: 'Cortafuegos: reglas de entrada/salida', path: '/modules/firewall/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/plesk-administration/plesk-for-linux-the-plesk-firewall.72046' },
      { label: 'Fail2Ban: protección contra fuerza bruta', path: '/admin/server-protection/settings', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/protection-against-brute-force-attacks-fail2ban.73381' },
      { label: 'ModSecurity: WAF para Apache/Nginx', path: '/admin/web-app-firewall/general', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/web-application-firewall-modsecurity.73383' },
      { label: 'Diagnosticar y reparar', path: '/modules/repair-kit/index.php/index', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/' },
      { label: 'Actualizaciones del sistema', path: '/admin/pum/updates-list', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/plesk-administration/updating-plesk.65256' },
    ],
  },
  {
    icon: Database,
    title: 'Bases de datos',
    panelPath: '/cp/server/db/',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/databases/',
    items: [
      { label: 'Bases de datos (en general)', path: '/cp/server/db/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/databases/' },
      { label: 'phpMyAdmin: acceso remoto o local', path: '/cp/server/db/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/databases/accessing-databases.71070' },
      { label: 'Backups automáticos de bases de datos', path: '/admin/backup/list/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/backing-up-and-restoring-data/backing-up-and-restoration.65262' },
    ],
  },
  {
    icon: Mail,
    title: 'Correo',
    panelPath: '/cp/server/mail/settings',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/mail/',
    items: [
      { label: 'Email Security', path: '/modules/email-security/index.php/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/mail/' },
      { label: 'Límites de envío (antispam)', path: '/cp/server/spam-filter/settings', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/mail/anti-spam-tool.65289' },
      { label: 'Configuración SMTP/relay', path: '/cp/server/mail/settings', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/mail/mail-server-settings.65288' },
    ],
  },
  {
    icon: FileText,
    title: 'Copias de seguridad',
    panelPath: '/admin/backup/list/',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/backing-up-and-restoring-data/',
    items: [
      { label: 'Copias de seguridad (en general)', path: '/admin/backup/list/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/backing-up-and-restoring-data/' },
      { label: 'Programación de backups (diario/semanal)', path: '/admin/backup/list/', doc: 'https://plesk.com/kb/docs/creating-backups-creating-a-scheduled-backup' },
      { label: 'Destino: local, FTP, cloud', path: '/admin/backup/list/', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/backing-up-and-restoring-data/backup-storage.65265' },
    ],
  },
  {
    icon: Clock,
    title: 'Tareas programadas',
    panelPath: '/admin/scheduler/tasks-list',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/scheduling-tasks.64993',
    items: [
      { label: 'Tareas programadas (en general)', path: '/admin/scheduler/tasks-list', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/scheduling-tasks.64993' },
      { label: 'Cron jobs del servidor', path: '/admin/scheduler/tasks-list', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/scheduling-tasks.64993' },
      { label: 'Renovación automática de certificados', path: '/admin/ssl-certificate/list', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/website-management/ssl-tls-certificates/obtaining-and-installing-free-ssl-tls-certificates-with-lets-encrypt.73378' },
    ],
  },
  {
    icon: Globe,
    title: 'DNS y red',
    panelPath: '/modules/monitoring/index.php/cloud/main?context=extNavButton_monitoring_1',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/dns/',
    items: [
      { label: 'Monitoring', path: '/modules/monitoring/index.php/cloud/main?context=extNavButton_monitoring_1', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/dns/dns-server-settings.65295' },
      { label: 'Configuración de IPv6', path: '/cp/dns/records', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/server-administration/ip-addresses.65252' },
      { label: 'Límites de ancho de banda por plan', path: '/admin/customer-service-plan/list?context=service-plans', doc: 'https://docs.plesk.com/en-US/obsidian/administrator-guide/customers-and-resellers/service-plans.65299' },
    ],
  },
  {
    icon: Key,
    title: 'API y acceso',
    panelPath: '/modules/rest-api/?context=tools',
    docUrl: 'https://docs.plesk.com/en-US/obsidian/api-rpc/about-rest-api.79359',
    items: [
      { label: 'API y acceso (en general)', path: '/modules/rest-api/?context=tools', doc: 'https://docs.plesk.com/en-US/obsidian/api-rpc/about-rest-api.79359' },
      { label: 'API REST: permisos y claves', path: '/modules/rest-api/?context=tools', doc: 'https://docs.plesk.com/en-US/obsidian/api-rpc/about-rest-api.79359' },
      { label: 'Acceso XML API por IP', path: '/modules/rest-api/?context=tools', doc: 'https://docs.plesk.com/en-US/obsidian/api-rpc/about-xml-api.28709' },
    ],
  },
];

const typeLabels: Record<string, string> = {
  admin: 'Administrador',
  administrator: 'Administrador',
  reseller: 'Revendedor',
  customer: 'Cliente',
};

export default function Configuracion() {
  const { data: config } = useConfig();
  const { data: clients, isLoading, error } = useClients();
  const pleskPanelBase = config?.pleskPanelBase ?? null;
  const customerListUrl = pleskPanelBase ? `${pleskPanelBase}/admin/customer/list` : null;
  const createCustomerUrl = pleskPanelBase ? `${pleskPanelBase}/admin/customer/create` : null;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Configuración</h1>
          <p className="text-muted-foreground">
            Gestión de usuarios y configuración del servidor en Plesk
          </p>
        </div>

        <ServersCard />

        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                Usuarios del servidor
              </span>
              <div className="flex gap-2">
                {createCustomerUrl && (
                  <Button variant="default" size="sm" asChild>
                    <a
                      href={createCustomerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gap-2"
                    >
                      <UserPlus className="h-4 w-4" />
                      Crear usuario
                    </a>
                  </Button>
                )}
                {customerListUrl && (
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href={customerListUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gap-2"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Gestionar en Plesk
                    </a>
                  </Button>
                )}
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : error ? (
              <p className="text-sm text-destructive">
                No se pudieron cargar los usuarios. Verifica la conexión a Plesk.
              </p>
            ) : !clients?.length ? (
              <p className="text-sm text-muted-foreground">
                No hay usuarios registrados en Plesk.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left py-3 px-2 font-medium">Usuario</th>
                      <th className="text-left py-3 px-2 font-medium">Nombre</th>
                      <th className="text-left py-3 px-2 font-medium">Tipo</th>
                      <th className="text-left py-3 px-2 font-medium">Email</th>
                      <th className="text-right py-3 px-2 font-medium">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((c) => {
                      const type = (c.type || c.role || 'customer')?.toLowerCase();
                      const Icon =
                        type === 'admin' || type === 'administrator'
                          ? Shield
                          : type === 'reseller'
                            ? UserCog
                            : UserCheck;
                      const editUrl =
                        pleskPanelBase && c.id
                          ? `${pleskPanelBase}/admin/customer/overview/id/${c.id}`
                          : null;
                      return (
                        <tr key={c.id} className="border-b border-border/50 hover:bg-muted/30">
                          <td className="py-3 px-2 font-medium">{c.login || '—'}</td>
                          <td className="py-3 px-2">{c.name || '—'}</td>
                          <td className="py-3 px-2">
                            <span className="inline-flex items-center gap-1.5">
                              <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                              {typeLabels[type] || type}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-muted-foreground">
                            {c.email || '—'}
                          </td>
                          <td className="py-3 px-2 text-right">
                            {editUrl && (
                              <Button variant="ghost" size="sm" asChild className="h-8">
                                <a
                                  href={editUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Editar en Plesk"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </a>
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-sm text-muted-foreground">
          La creación, edición y eliminación de usuarios se realiza desde el panel de Plesk.
          Usa los enlaces anteriores para acceder a la gestión completa.
        </p>

        <AlertsCard />

        <div>
          <h2 className="text-lg font-semibold text-foreground mb-4">Configuración del servidor</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Sugerencias de ajustes a nivel servidor en Plesk. Accede a{' '}
            <strong>Herramientas y configuración</strong> para modificar la configuración.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {serverSettings.map(({ icon: Icon, title, panelPath, docUrl, items }) => (
              <Card key={title} className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-primary" />
                      {title}
                    </span>
                    <div className="flex gap-1">
                      {pleskPanelBase && (
                        <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs">
                          <a href={`${pleskPanelBase}${panelPath}`} target="_blank" rel="noopener noreferrer" title="Abrir en Plesk">
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs">
                        <a href={docUrl} target="_blank" rel="noopener noreferrer" title="Documentación">
                          Doc
                        </a>
                      </Button>
                    </div>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2 text-sm text-muted-foreground">
                    {items.map((item) => (
                      <li key={item.label} className="flex items-start gap-2">
                        <span className="text-primary mt-0.5">•</span>
                        <span className="flex-1">
                          {pleskPanelBase ? (
                            <a
                              href={`${pleskPanelBase}${item.path}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-foreground hover:text-primary hover:underline"
                            >
                              {item.label}
                            </a>
                          ) : (
                            item.label
                          )}
                          {' · '}
                          <a
                            href={item.doc}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-muted-foreground hover:text-primary"
                          >
                            doc
                          </a>
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
