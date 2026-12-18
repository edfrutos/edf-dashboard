import type { ActionLogEvent } from '@/types/domain';

/** Tipos de acción de event_log, en sustantivo para no depender del género del objeto */
export const ACTION_TYPE_LABELS: Record<string, string> = {
  created: 'Creación',
  updated: 'Modificación',
  deleted: 'Eliminación',
  status_changed: 'Cambio de estado',
  started: 'Arranque',
  stopped: 'Parada',
  installed: 'Instalación',
  uninstalled: 'Desinstalación',
  siteapp_added: 'Alta de aplicación',
  siteapp_removed: 'Baja de aplicación',
  expired: 'Caducidad',
  terminated: 'Finalización',
  exceeded: 'Límite superado',
  guid_changed: 'Cambio de GUID',
};

/** Clases de objeto de event_log (las de la documentación de la XML API) */
export const ACTION_CLASS_LABELS: Record<string, string> = {
  license: 'Licencia',
  service: 'Servicio',
  ip_address: 'Dirección IP',
  admin_info: 'Datos del administrador',
  siteapp: 'Aplicación',
  client: 'Cliente',
  client_limits: 'Límites del cliente',
  client_status: 'Estado del cliente',
  client_perms: 'Permisos del cliente',
  client_ip_pool: 'IP del cliente',
  client_limit_size: 'Límite de disco del cliente',
  client_limit_traffic: 'Límite de tráfico del cliente',
  reseller: 'Revendedor',
  reseller_limits: 'Límites del revendedor',
  reseller_status: 'Estado del revendedor',
  reseller_perms: 'Permisos del revendedor',
  reseller_ip_pool: 'IP del revendedor',
  reseller_limit_size: 'Límite de disco del revendedor',
  reseller_limit_traffic: 'Límite de tráfico del revendedor',
  db: 'Base de datos',
  'db-user': 'Usuario de base de datos',
  db_server: 'Servidor de bases de datos',
  site: 'Sitio',
  domain: 'Dominio',
  domain_limits: 'Límites del dominio',
  domain_user: 'Usuario del dominio',
  domain_status: 'Estado del dominio',
  domain_alias: 'Alias de dominio',
  domain_limit_size: 'Límite de disco del dominio',
  domain_limit_traffic: 'Límite de tráfico del dominio',
  phosting: 'Alojamiento web',
  fhosting: 'Redirección web',
  subdomain: 'Subdominio',
  mailname: 'Buzón de correo',
  mailname_antivirus: 'Antivirus del buzón',
  mailname_spamfilter: 'Filtro antispam',
  mailname_mailgroup: 'Grupo de correo',
  mailname_autoresponder: 'Respuesta automática',
  mailname_attachment: 'Adjunto de correo',
  maillist: 'Lista de correo',
  webuser: 'Usuario web',
  dns_zone: 'Zona DNS',
  remote_dns: 'DNS remoto',
  session_preferences: 'Preferencias de sesión',
  dashboard_preset: 'Plantilla del panel',
  dashboard_preset_type: 'Plantilla del panel',
  dashboard_preset_name: 'Plantilla del panel',
  plesk_component: 'Componente de Plesk',
  health_parameter: 'Parámetro de salud',
};

/** Si Plesk añade un valor nuevo se muestra tal cual en lugar de ocultarlo */
export const actionTypeLabel = (type: string) => ACTION_TYPE_LABELS[type] ?? (type || 'Desconocida');
export const actionClassLabel = (cls: string) => ACTION_CLASS_LABELS[cls] ?? (cls || 'Objeto');

export type ActionTone = 'create' | 'delete' | 'warning' | 'neutral';

/** Color de la acción: altas en verde, bajas en rojo, paradas y caducidades en ámbar */
export function actionTone(type: string): ActionTone {
  if (type === 'created' || type === 'installed' || type === 'siteapp_added' || type === 'started') return 'create';
  if (type === 'deleted' || type === 'uninstalled' || type === 'siteapp_removed' || type === 'terminated') return 'delete';
  if (type === 'stopped' || type === 'expired' || type === 'exceeded') return 'warning';
  return 'neutral';
}

/** Búsqueda sin distinguir mayúsculas ni tildes en objeto, usuario, IP y los textos traducidos */
export function filterActionLog(events: ActionLogEvent[], query: string): ActionLogEvent[] {
  const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const q = normalize(query.trim());
  if (!q) return events;
  return events.filter((e) =>
    [e.objectId, e.user, e.host, actionTypeLabel(e.type), actionClassLabel(e.class)].some((field) => normalize(field).includes(q)),
  );
}

/** «hace 5 min», «hace 3 h», «hace 2 días»; para más de una semana, la fecha */
export function formatRelative(t: number, now: number = Date.now()): string {
  const diffMin = Math.max(0, Math.round((now - t) / 60000));
  if (diffMin < 1) return 'ahora';
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `hace ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `hace ${diffD} ${diffD === 1 ? 'día' : 'días'}`;
  return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}
