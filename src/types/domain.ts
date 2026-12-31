export type DomainStatus = 'active' | 'inactive' | 'expired' | 'pending';
/**
 * untrusted: el certificado no valida (autofirmado, CA desconocida, nombre distinto…)
 * unknown: la comprobación no pudo completarse (timeout, DNS…); causa en sslError
 * none: conexión completada sin certificado
 */
export type SSLStatus = 'valid' | 'expiring' | 'expired' | 'untrusted' | 'unknown' | 'none';

export interface Domain {
  id: string;
  name: string;
  ip: string;
  status: DomainStatus;
  /** Inactivo a propósito (PLESK_DOMAINS_EXPECTED_INACTIVE): no cuenta como aviso */
  expectedInactive?: boolean;
  sslStatus: SSLStatus;
  sslExpiry: string;
  /** Causa cuando sslStatus es 'untrusted' (p. ej. DEPTH_ZERO_SELF_SIGNED_CERT) o 'unknown' (p. ej. TIMEOUT) */
  sslError?: string;
  domainExpiry: string;
  diskUsage: number; // MB
  diskQuota: number; // MB
  bandwidth: number; // GB used this month
  createdAt: string;
  lastUpdated: string;
  baseDomainId?: number;
  isSubdomain?: boolean;
  /** Suscripción (webspace) de la que salen disco y tráfico; en subdominios es la del dominio padre */
  subscriptionId?: string;
  /** true si disco/tráfico son los de la suscripción padre (no sumar con ella) */
  sharedStats?: boolean;
  /** type/domain para subdominios; type/site para dominios principales (p. ej. ejemplo.com, multisitio) */
  pleskOverviewType?: 'domain' | 'site';
}

/** Servicio de Plesk según la XML API (services_state). state: 'running' | 'stopped' | otro valor de Plesk */
export interface ServerService {
  id: string;
  title: string;
  state: string;
  /** Detenido a propósito (PLESK_SERVICES_EXPECTED_STOPPED): no cuenta como alerta */
  expectedStopped?: boolean;
}

/** Las métricas son null cuando Plesk no las proporciona (XML API sin configurar o caída). */
/** Muestra del histórico de métricas (porcentajes; null si Plesk no informó ese dato) */
export interface MetricsSample {
  /** Marca de tiempo en ms */
  t: number;
  cpu: number | null;
  /** Solo en rangos agregados (7 días): pico de CPU del tramo */
  cpuMax?: number | null;
  ram: number | null;
  disk: number | null;
}

export type MetricsRange = '24h' | '7d';

export interface MetricsHistory {
  range: MetricsRange;
  /** Intervalo de muestreo del backend en ms */
  intervalMs: number;
  /** false si el backend no está muestreando (sin PLESK_USER/PLESK_PASSWORD) */
  sampling: boolean;
  samples: MetricsSample[];
}

/** Entrada del Registro de acciones de Plesk (event_log de la XML API) */
export interface ActionLogEvent {
  id: number;
  /** created, updated, deleted, status_changed, started, stopped… */
  type: string;
  /** Marca de tiempo en ms; null si Plesk no la dio */
  time: number | null;
  /** Clase del objeto afectado: domain, mailname, dns_zone, service… */
  class: string;
  /** Identificador legible del objeto (nombre de dominio, buzón, servicio…) */
  objectId: string;
  /** Login de quien hizo la acción (vacío en acciones del sistema) */
  user: string;
  /** IP desde la que se hizo */
  host: string;
}

export interface ServerActivity {
  /** false si el backend no tiene PLESK_USER/PLESK_PASSWORD para la XML API */
  available: boolean;
  /** La más reciente primero */
  events: ActionLogEvent[];
}

/** Fichero de log que el backend puede leer (LOG_FILES) */
export interface LogSource {
  id: string;
  name: string;
  path: string;
}

export type LogLevel = 'error' | 'warning' | 'info';

export interface LogLine {
  text: string;
  level: LogLevel;
}

export interface LogTailOk extends LogSource {
  available: true;
  size: number;
  /** Última modificación en ms */
  modifiedAt: number;
  /** Hay líneas más antiguas que no se devuelven */
  truncated: boolean;
  /** La más reciente primero */
  lines: LogLine[];
}

export interface LogTailUnavailable extends LogSource {
  available: false;
  reason: 'not_found' | 'permission' | 'not_file' | 'error';
  message: string;
}

/** Final de un fichero de log, o por qué no se pudo leer */
export type LogTail = LogTailOk | LogTailUnavailable;

export interface ServerStats {
  cpuUsage: number | null;
  /** Indica si el valor proviene de Plesk directo (exact) o de estimación por load average (estimated) */
  cpuUsageNote?: 'exact' | 'estimated' | null;
  ramUsage: number | null;
  ramTotal: number | null;
  diskUsage: number | null;
  diskTotal: number | null;
  uptime: string | null;
  /** Servicios instalados y su estado real; null si no hay datos de la XML API */
  services?: ServerService[] | null;
  /** false si no hay métricas de la XML API (PLESK_USER/PLESK_PASSWORD) */
  metricsAvailable?: boolean;
  hostname: string;
  os: string;
  pleskVersion: string;
}

/** Avisos fuera del panel (GET /api/alerts) */
export type AlertChannelName = 'telegram' | 'email';

export interface AlertChannel {
  name: AlertChannelName;
  /** Destino visible: «chat 123456» o la dirección de correo (nunca el token ni la contraseña) */
  target: string;
}

export interface ActiveAlert {
  key: string;
  severity: 'critical' | 'warning';
  title: string;
  detail: string;
  /** Desde cuándo está activa (epoch ms) */
  since: number;
  /** false mientras no se haya confirmado o no haya llegado a ningún canal */
  notified: boolean;
  /** De qué servidor es (solo si hay varios) */
  host?: string;
}

export interface AlertSendResult {
  channel: AlertChannelName;
  ok: boolean;
  error?: string;
}

/** Un mensaje que salió (o intentó salir) por los canales */
export interface SentAlert {
  at: number;
  kind: 'alert' | 'test';
  /** Servidor del que avisaba */
  host?: string | null;
  /** Cambios que contaba, uno por línea y con su icono */
  lines: string[];
  results: AlertSendResult[];
  /** Intentos seguidos del mismo mensaje cuando no llegaba por ningún canal */
  attempts: number;
}

export interface AlertsStatus {
  enabled: boolean;
  channels: AlertChannel[];
  settings: { diskPercent: number; ramPercent: number; sslDays: number; remindHours: number };
  /** false si falta la XML API: solo se vigilan los certificados */
  serverChecks: boolean;
  lastSslCheckAt: number | null;
  /** Si se comprueba cada 5 min que las webs responden. Falta en respuestas guardadas por versiones anteriores */
  webChecks?: boolean;
  lastWebCheck?: { at: number; checked: number } | null;
  /** Últimos 50 mensajes, del más reciente al más antiguo. Falta en respuestas guardadas por versiones anteriores */
  history?: SentAlert[];
  active: ActiveAlert[];
}

/** Un servidor Plesk del panel. La API nunca devuelve su API key ni su contraseña. */
export interface PleskServer {
  id: string;
  name: string;
  url: string;
  /** El del .env: no se edita desde la web */
  primary: boolean;
  user: string;
  /** Con usuario y contraseña hay métricas, servicios y actividad; sin ellos, solo dominios */
  hasXmlApi: boolean;
  insecureTls: boolean;
  expectedStopped: string[];
  expectedInactive: string[];
}

/** Datos del formulario. Al editar, una clave o contraseña vacía conserva la guardada. */
export interface PleskServerInput {
  name: string;
  url: string;
  apiKey: string;
  user: string;
  password: string;
  insecureTls: boolean;
  expectedStopped: string;
  expectedInactive: string;
  /** Guardar aunque la prueba de conexión falle */
  force?: boolean;
}

/** Gravedad CVSS de Wordfence; null si el fallo no tiene puntuación */
export type VulnRating = 'Critical' | 'High' | 'Medium' | 'Low' | 'None';

export interface WordPressVuln {
  id: string;
  title: string;
  rating: VulnRating | null;
  score: number | null;
  cve: string | null;
  /** Ficha en Wordfence Intelligence */
  link: string | null;
  published: string | null;
}

/** Un plugin, tema o el propio WordPress con fallos conocidos en la versión instalada */
export interface WordPressVulnerableItem {
  type: 'core' | 'plugin' | 'theme';
  slug: string;
  name: string;
  version: string;
  /** De WP-CLI: active, inactive, active-network… */
  status: string | null;
  /** Versión que corrige todos sus fallos; null si alguno no tiene corrección */
  fixedIn: string | null;
  unpatched: boolean;
  vulns: WordPressVuln[];
}

/** WordPress, un plugin o un tema con versión nueva, según la última comprobación de esa web */
export interface WordPressUpdate {
  type: 'core' | 'plugin' | 'theme';
  slug: string;
  name: string;
  version: string | null;
  /** Versión nueva; null si WordPress no la dice */
  updateVersion: string | null;
  status: string | null;
  /** false si la versión nueva exige un PHP o un WordPress más recientes */
  available: boolean;
}

export interface WordPressSite {
  /** Id de la instalación en WP Toolkit */
  id: number;
  url: string;
  host: string;
  name: string;
  version: string | null;
  /** false si WP Toolkit no pudo leer sus plugins (error) */
  ok: boolean;
  error?: string;
  /** Programas revisados (WordPress, plugins y temas) */
  checked: number;
  items: WordPressVulnerableItem[];
  /** Lo que tiene versión nueva (falta en las comprobaciones anteriores a esta función) */
  updates?: WordPressUpdate[];
  /** Cuándo buscó actualizaciones la propia web; null si no consta y sin definir si no se pudo leer */
  updatesCheckedAt?: number | null;
}

export interface WordPressStatus {
  /** false sin WORDFENCE_API_KEY */
  configured: boolean;
  scanning: boolean;
  lastScanAt: number | null;
  /** Cuándo se leyeron las webs: posterior a lastScanAt si después falló solo la base de fallos */
  updatesAt?: number | null;
  nextScanAt: number | null;
  /** Última comprobación fallida, si es posterior a la última correcta */
  error: { at: number; message: string } | null;
  /** null hasta la primera comprobación correcta */
  sites: WordPressSite[] | null;
}

/* ---------- Plugins y temas de WordPress: buscar y actualizar con un ZIP ---------- */

/** Lo que se actualiza con un ZIP: el comando de WP-CLI (`wp plugin …`, `wp theme …`) */
export type PluginType = 'plugin' | 'theme';

/** Una web que tiene el plugin o el tema, según la última lista */
export interface PluginSite {
  /** Id de la instalación en WP Toolkit */
  id: number;
  host: string;
  url: string;
  version: string | null;
  /** De WP-CLI: active, inactive, active-network…; en temas, parent si es el padre del activo */
  status: string | null;
}

export interface PluginMatch {
  type: PluginType;
  slug: string;
  title: string;
  sites: PluginSite[];
}

export interface PluginSearchResult {
  results: PluginMatch[];
  /** Webs cuyos plugins no se pudieron leer */
  failed: string[];
}

export type PluginJobState = 'pending' | 'running' | 'ok' | 'warning' | 'error';

export interface PluginJobSite {
  id: number;
  host: string;
  url: string;
  state: PluginJobState;
  before: string | null;
  statusBefore: string | null;
  after: string | null;
  statusAfter: string | null;
  /** Código HTTP de la portada tras actualizar */
  http: number | null;
  message: string | null;
  /** Si estaba en una carpeta doble y se ha corregido, su nombre nuevo */
  fixedSlug?: string | null;
}

export interface PluginJob {
  id: string;
  type: PluginType;
  slug: string;
  zipName: string;
  activate: 'all' | 'keep';
  startedAt: number;
  finishedAt: number | null;
  sites: PluginJobSite[];
}

export interface PluginsStatus {
  /** Cuándo se leyeron los plugins de las webs; null si todavía no */
  inventoryAt: number | null;
  refreshing: boolean;
  refreshError: { at: number; message: string } | null;
  sites: number;
  /** Por qué no se puede subir un ZIP a este servidor; null si se puede */
  uploadProblem: string | null;
  maxZipBytes: number;
  /** La última actualización (en marcha o terminada) */
  job: PluginJob | null;
}

export interface PluginUpload {
  id: string;
  name: string;
  size: number;
  /** Carpetas de primer nivel del ZIP: la del plugin o el tema tiene que llamarse como su slug */
  folders: string[];
}

export interface PluginUpdateRequest {
  type: PluginType;
  uploadId: string;
  slug: string;
  siteIds: number[];
  /** En un tema, siempre keep: no se activa desde el panel */
  activate: 'all' | 'keep';
  /** El slug escrito a mano, como confirmación */
  confirm: string;
}
