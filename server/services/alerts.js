/**
 * Avisos fuera del panel (correo, Telegram): qué está mal ahora y cuándo hay que contarlo.
 *
 * - Los evaluadores convierten las estadísticas del servidor o la lista de dominios en
 *   «condiciones» activas (servicio detenido, disco alto, SSL a punto de vencer, Plesk caído).
 * - AlertTracker recuerda qué condiciones están activas y cuáles se han avisado, para no repetir:
 *   avisa cuando una condición aparece (confirmada en N comprobaciones seguidas), recuerda cada
 *   ALERT_REMIND_HOURS mientras siga y avisa cuando se resuelve. El estado se guarda en disco:
 *   un reinicio (cada despliegue reinicia el servicio) no vuelve a enviar lo ya avisado.
 */
import fs from 'fs/promises';
import path from 'path';

export const DEFAULT_ALERTS_STATE_FILE = path.resolve(import.meta.dirname, '../../data/alerts-state.json');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Comprobaciones seguidas (cada 5 min) que debe durar una condición antes de avisar */
export const CONFIRMATIONS = {
  // Un fallo suelto de la API (reinicio de Plesk, actualización) no es una caída
  plesk: 3,
  // Plesk reinicia servicios al aplicar cambios o actualizaciones: un detenido de un momento no avisa
  service: 2,
  disk: 1,
  ram: 1,
  ssl: 1,
  panelssl: 1,
  // Un reinicio del servidor web o una actualización (WordPress responde 503) no es una caída
  web: 2,
  wp: 1,
  // Una revisión cada 12 h: esperar a otra retrasaría medio día el aviso de una web rota
  wpsite: 1,
};

/** Puntos por debajo del umbral a los que tiene que bajar el uso para darse por resuelto (evita avisos en bucle) */
export const HYSTERESIS = 5;

const numberEnv = (value, fallback, { min, max }) => {
  if (value === undefined || String(value).trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

/** Umbrales y recordatorios desde el entorno (valores fuera de rango usan el valor por defecto) */
export function getAlertSettings(env = process.env) {
  return {
    diskPercent: numberEnv(env.ALERT_DISK_PERCENT, 90, { min: 1, max: 100 }),
    ramPercent: numberEnv(env.ALERT_RAM_PERCENT, 95, { min: 1, max: 100 }),
    sslDays: numberEnv(env.ALERT_SSL_DAYS, 14, { min: 0, max: 365 }),
    // 0 = no recordar nunca (solo el aviso inicial y el de resuelto)
    remindHours: numberEnv(env.ALERT_REMIND_HOURS, 24, { min: 0, max: 24 * 30 }),
    // Comprobar cada 5 min que las webs responden (0 = no), y cuáles no (con sus subdominios)
    webChecks: !['0', 'false', 'no'].includes(String(env.ALERT_WEB_CHECK ?? '').trim().toLowerCase()),
    webExclude: String(env.ALERT_WEB_EXCLUDE ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase().replace(/^\*?\./, ''))
      .filter(Boolean),
    // Un mensaje con las actualizaciones de WordPress que van apareciendo (0 = solo en el panel)
    wpUpdates: !['0', 'false', 'no'].includes(String(env.ALERT_WP_UPDATES ?? '').trim().toLowerCase()),
    panelUrl: (env.ALERT_PANEL_URL || '').trim().replace(/\/$/, '') || null,
  };
}

const kindOf = (key) => key.split(':')[0];

const percent = (used, total) =>
  typeof used === 'number' && typeof total === 'number' && Number.isFinite(used) && total > 0
    ? Math.round((used / total) * 1000) / 10
    : null;

const formatPct = (n) => `${String(n).replace('.', ',')} %`;

/** Cómo se cierra un aviso: el problema se arregló, o se ha dejado de vigilar (que no es lo mismo) */
const recovered = (title, detail = '') => ({ outcome: 'recovered', title, detail });
const unwatched = (title, detail = '') => ({ outcome: 'unwatched', title, detail });

/**
 * Condiciones del servidor a partir del resultado de una consulta del muestreador.
 * @param {{ ok: boolean, stats?: object, error?: Error }} result
 * @param {object} settings getAlertSettings()
 * @param {(key: string) => boolean} isActive si la condición ya estaba activa (para la histéresis)
 * @returns {{ scope: string[], conditions: Array<{key, severity, title, detail}>, closings: object }}
 *   scope: tipos de condición evaluados; las activas de esos tipos que no aparezcan se cierran.
 *   closings: por clave, cómo contar el cierre ({ outcome, title, detail }) si había un aviso activo.
 */
export function evaluateServer(result, settings, isActive = () => false) {
  // Sin datos no se sabe nada de servicios ni de uso: solo se evalúa la caída, el resto queda como estaba
  if (!result?.ok || !result.stats?.metricsAvailable) {
    const reason = result?.ok
      ? 'la XML API no devuelve estadísticas (revisa PLESK_USER y PLESK_PASSWORD)'
      : result?.error?.message || 'error desconocido';
    return {
      scope: ['plesk'],
      conditions: [{ key: 'plesk', severity: 'critical', title: 'Plesk no responde', detail: reason }],
      closings: {},
    };
  }

  const { stats } = result;
  const conditions = [];
  const closings = { plesk: recovered('Plesk vuelve a responder') };
  // Solo se evalúa lo que Plesk ha devuelto: un dato que falta no significa que el problema se haya resuelto
  const scope = ['plesk'];
  if (Array.isArray(stats.services)) scope.push('service');
  for (const s of Array.isArray(stats.services) ? stats.services : []) {
    if (!s?.id) continue;
    const key = `service:${s.id}`;
    const name = s.title || s.id;
    if (s.state === 'running') {
      closings[key] = recovered(`${name} vuelve a funcionar`);
      continue;
    }
    if (s.expectedStopped) {
      closings[key] = unwatched(`${name}: ya no se vigila`, 'marcado como detenido a propósito');
      continue;
    }
    conditions.push({
      key,
      severity: 'critical',
      title: `Servicio detenido: ${name}`,
      detail: s.state === 'stopped' ? 'detenido' : `en estado «${s.state}»`,
    });
  }

  const usage = [
    { key: 'disk', label: 'Disco', value: percent(stats.diskUsage, stats.diskTotal), threshold: settings.diskPercent },
    { key: 'ram', label: 'RAM', value: percent(stats.ramUsage, stats.ramTotal), threshold: settings.ramPercent },
  ];
  for (const { key, label, value, threshold } of usage) {
    if (value === null) continue;
    scope.push(key);
    const limit = isActive(key) ? threshold - HYSTERESIS : threshold;
    if (value < limit) {
      closings[key] = recovered(`${label} baja al ${formatPct(value)}`, `umbral ${formatPct(threshold)}`);
      continue;
    }
    conditions.push({
      key,
      severity: value >= 98 ? 'critical' : 'warning',
      title: `${label} al ${formatPct(value)}`,
      detail: `umbral ${formatPct(threshold)}`,
    });
  }

  return { scope, conditions, closings };
}

/** Días hasta una fecha YYYY-MM-DD (negativo si ya pasó); null si no es válida */
export function daysUntil(dateStr, now = Date.now()) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return null;
  const t = Date.parse(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const today = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((t - today) / DAY_MS);
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Condiciones de certificados: vencidos, no confiables o que vencen en ≤ sslDays días.
 * Se ignoran los dominios inactivos a propósito (PLESK_DOMAINS_EXPECTED_INACTIVE) y las
 * comprobaciones que no pudieron completarse ('unknown': un fallo de red no es un certificado roto,
 * ni tampoco uno arreglado: un aviso activo de ese dominio se queda como estaba, en `keep`).
 * @param {string} [kind] tipo de aviso: 'ssl' (dominios) o 'panelssl' (el del propio Plesk)
 */
export function evaluateSsl(domains, settings, now = Date.now(), kind = 'ssl') {
  const conditions = [];
  const closings = {};
  const keep = [];
  const seen = new Set();
  for (const d of Array.isArray(domains) ? domains : []) {
    const name = typeof d?.name === 'string' ? d.name.trim().toLowerCase() : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const key = `${kind}:${name}`;
    const label = d.label ?? name;
    if (d.expectedInactive) {
      closings[key] = unwatched(`SSL de ${label}: ya no se vigila`, 'dominio marcado como inactivo a propósito');
      continue;
    }
    const days = daysUntil(d.sslExpiry, now);
    if (d.sslStatus === 'expired' || (days !== null && days < 0 && d.sslStatus !== 'none')) {
      conditions.push({ key, severity: 'critical', title: `SSL vencido: ${label}`, detail: d.sslExpiry ? `venció el ${d.sslExpiry}` : 'certificado vencido' });
    } else if (d.sslStatus === 'untrusted') {
      conditions.push({ key, severity: 'critical', title: `SSL no confiable: ${label}`, detail: d.sslError || 'el certificado no valida' });
    } else if ((d.sslStatus === 'expiring' || d.sslStatus === 'valid') && days !== null && days <= settings.sslDays) {
      conditions.push({
        key,
        severity: 'warning',
        title: `SSL a punto de vencer: ${label}`,
        detail: days === 0 ? 'vence hoy' : `vence en ${plural(days, 'día', 'días')} (${d.sslExpiry})`,
      });
    } else if (d.sslStatus === 'none') {
      closings[key] = unwatched(`SSL de ${label}: ya no se vigila`, 'el dominio no tiene certificado');
    } else if ((d.sslStatus === 'expiring' || d.sslStatus === 'valid') && days !== null) {
      closings[key] = recovered(`SSL en regla: ${label}`, `vence el ${d.sslExpiry}`);
    } else {
      keep.push(key);
    }
  }
  return { scope: [kind], conditions, closings, keep };
}

/**
 * Webs caídas o con error (webCheck.js). Una web que no se pudo comprobar ('unknown') deja su aviso como estaba.
 * @param {Array<{ name, state, detail }>} results
 */
export function evaluateWebs(results) {
  const conditions = [];
  const closings = {};
  const keep = [];
  for (const { name, state, detail } of results) {
    const key = `web:${name}`;
    if (state === 'up') closings[key] = recovered(`${name} vuelve a responder`);
    else if (state === 'unknown') keep.push(key);
    else conditions.push({ key, severity: 'critical', title: `${state === 'down' ? 'Web caída' : 'Web con error'}: ${name}`, detail });
  }
  return { scope: ['web'], conditions, closings, keep };
}

const RATING_NAMES = { Critical: 'crítica', High: 'alta' };
const TYPE_NAMES = { core: 'WordPress', plugin: 'plugin', theme: 'tema' };

/** Prefijo de las claves de una instalación de WordPress: wp:<id de WP Toolkit>:<tipo>:<slug> */
const wpPrefix = (siteId) => `wp:${siteId}:`;

/**
 * Condiciones de vulnerabilidades en WordPress (services/wordpress.js): una por programa con algún
 * fallo de gravedad crítica o alta. Una instalación que no se pudo revisar deja sus avisos como estaban.
 * @param {{ sites: Array }} result resultado de WordPressScanner (solo los correctos)
 * @param {Array<{ key: string, title: string }>} active avisos activos (tracker.list())
 */
export function evaluateWordPress(result, active = []) {
  const conditions = [];
  const closings = {};
  const keep = [];
  const sites = new Map();
  for (const site of Array.isArray(result?.sites) ? result.sites : []) {
    if (!Number.isFinite(site?.id)) continue;
    sites.set(site.id, site);
    if (!site.ok) {
      keep.push(...active.filter((a) => a.key.startsWith(wpPrefix(site.id))).map((a) => a.key));
      continue;
    }
    for (const item of Array.isArray(site.items) ? site.items : []) {
      const serious = item.vulns.filter((v) => RATING_NAMES[v.rating]);
      if (serious.length === 0) continue;
      const [worst] = serious;
      const others = serious.length - 1;
      const what = item.type === 'core' ? `WordPress ${item.version}` : `${item.name} ${item.version}`;
      const fix = item.unpatched
        ? 'sin versión corregida: desactívalo y bórralo'
        : item.type === 'core'
          ? `actualiza WordPress a ${item.fixedIn}`
          : `actualiza a ${item.fixedIn}`;
      conditions.push({
        key: `${wpPrefix(site.id)}${item.type}:${item.slug}`,
        severity: serious.some((v) => v.rating === 'Critical') ? 'critical' : 'warning',
        title: `Vulnerable en ${site.host}: ${what}`,
        detail: [
          `${TYPE_NAMES[item.type] ?? item.type}${item.status === 'inactive' ? ' desactivado' : ''}`,
          `${worst.title} (${RATING_NAMES[worst.rating]}${worst.score !== null ? ` ${String(worst.score).replace('.', ',')}` : ''})`,
          ...(others > 0 ? [`y ${others} ${others === 1 ? 'fallo grave más' : 'fallos graves más'}`] : []),
          fix,
        ].join(' · '),
      });
    }
  }
  const present = new Set([...conditions.map((c) => c.key), ...keep]);
  for (const a of active) {
    if (!a.key.startsWith('wp:') || present.has(a.key)) continue;
    const site = sites.get(Number(a.key.split(':')[1]));
    // El título del aviso era «Vulnerable en <web>: <programa> <versión>»
    const what = a.title.replace(/^Vulnerable en /, '');
    closings[a.key] = site
      ? recovered(`Ya no es vulnerable: ${what}`, 'actualizado o eliminado')
      : unwatched(`Ya no se vigila: ${what}`, 'la instalación ya no aparece en WP Toolkit');
  }
  return { scope: ['wp'], conditions, closings, keep };
}

/**
 * Condiciones de las webs que WP Toolkit no puede leer (base de datos caída, error de PHP, ficheros que
 * faltan): además de estar probablemente rotas, sus fallos y actualizaciones dejan de conocerse.
 */
export function evaluateWordPressSites(result, active = []) {
  const conditions = [];
  const closings = {};
  const hosts = new Map();
  for (const site of Array.isArray(result?.sites) ? result.sites : []) {
    if (!Number.isFinite(site?.id)) continue;
    const key = `wpsite:${site.id}`;
    hosts.set(key, site.host);
    if (site.ok) closings[key] = recovered(`${site.host} se vuelve a poder revisar`);
    else conditions.push({ key, severity: 'warning', title: `WordPress con errores: ${site.host}`, detail: `no se pudo revisar · ${site.error || 'error desconocido'}` });
  }
  for (const a of active) {
    if (!a.key.startsWith('wpsite:') || hosts.has(a.key)) continue;
    closings[a.key] = unwatched(a.title, 'la instalación ya no aparece en WP Toolkit');
  }
  return { scope: ['wpsite'], conditions, closings, keep: [] };
}

/** Varias evaluaciones en una, para que salgan en un solo mensaje */
export const mergeEvaluations = (list) => ({
  scope: list.flatMap((e) => e.scope),
  conditions: list.flatMap((e) => e.conditions),
  closings: Object.assign({}, ...list.map((e) => e.closings)),
  keep: list.flatMap((e) => e.keep ?? []),
});

/** Lo que se recuerda de una actualización avisada que ya no aparece: si vuelve antes, no se repite */
const TOLD_UPDATE_MS = 90 * DAY_MS;
/** Telegram corta los mensajes largos: el detalle completo está en el panel */
const UPDATES_PER_SITE = 8;
const UPDATES_SITES = 15;

/** Clave de una actualización: con su versión, para volver a avisar cuando salga otra */
const updateKey = (site, u) => `${site.id}:${u.type}:${u.slug}:${u.updateVersion ?? ''}`;

/**
 * Mensaje con las actualizaciones que se pueden instalar, una línea por web.
 * @param {Array<{ host: string, updates: Array }>} sites
 */
export function formatUpdates(sites) {
  const total = sites.reduce((n, s) => n + s.updates.length, 0);
  const lines = sites.slice(0, UPDATES_SITES).map(({ host, updates }) => {
    const shown = updates.slice(0, UPDATES_PER_SITE).map((u) => `${u.name} ${u.version ?? '?'} → ${u.updateVersion ?? 'nueva'}`);
    const more = updates.length - shown.length;
    return `⬆️ ${host}: ${shown.join(', ')}${more > 0 ? ` y ${more} más` : ''}`;
  });
  const moreSites = sites.length - lines.length;
  if (moreSites > 0) lines.push(`…y en ${plural(moreSites, 'web más', 'webs más')}`);
  return { title: plural(total, 'actualización nueva de WordPress', 'actualizaciones nuevas de WordPress'), lines };
}

/**
 * Estado de las condiciones y decisión de qué avisar.
 * update() devuelve los eventos (trigger, remind, resolve); markSent() los da por enviados.
 * Un aviso inicial que no llega a ningún canal queda pendiente y se reintenta en la siguiente comprobación.
 */
export class AlertTracker {
  constructor({ file = null, now = () => Date.now(), remindMs = DAY_MS } = {}) {
    this.file = file;
    this.now = now;
    this.remindMs = remindMs;
    this.active = new Map();
    /** Actualizaciones de WordPress ya avisadas: clave → última vez que se vio pendiente */
    this.toldUpdates = new Map();
    this.writing = Promise.resolve();
  }

  has(key) {
    return this.active.has(key);
  }

  /**
   * @param {{ scope: string[], conditions: Array<{key, severity, title, detail}>, closings?: object, keep?: string[] }} evaluation
   *   closings: cómo contar el cierre de cada clave; keep: claves sin datos esta vez, que siguen como estaban
   * @returns {Array<{type: 'trigger'|'remind'|'resolve', key, severity, title, detail, since, outcome?: 'recovered'|'unwatched'}>}
   */
  update({ scope, conditions, closings = {}, keep = [] }) {
    const now = this.now();
    const events = [];
    const present = new Set(keep);

    for (const c of conditions) {
      present.add(c.key);
      const prev = this.active.get(c.key);
      const entry = prev
        ? { ...prev, severity: c.severity, title: c.title, detail: c.detail, seen: prev.seen + 1 }
        : { key: c.key, severity: c.severity, title: c.title, detail: c.detail, since: now, seen: 1, notifiedAt: null, lastSentAt: null };
      this.active.set(c.key, entry);

      const needed = CONFIRMATIONS[kindOf(c.key)] ?? 1;
      if (!entry.notifiedAt) {
        if (entry.seen >= needed) events.push({ type: 'trigger', ...pick(entry) });
      } else if (this.remindMs > 0 && now - entry.lastSentAt >= this.remindMs) {
        events.push({ type: 'remind', ...pick(entry) });
      }
    }

    for (const [key, entry] of this.active) {
      if (present.has(key) || !scope.includes(kindOf(key))) continue;
      this.active.delete(key);
      // Lo que nunca se llegó a avisar (no confirmado) desaparece sin ruido
      // Sin cierre conocido, el servicio o el dominio ya no está en la lista: no consta que se arreglara
      const closing = closings[key] ?? unwatched(entry.title, kindOf(key) === 'web' ? 'inactiva, excluida o ya no aparece en Plesk' : 'ya no aparece en Plesk');
      if (entry.notifiedAt) events.push({ type: 'resolve', ...pick(entry), ...closing });
    }

    this.save();
    return events;
  }

  /** Marca como enviados los avisos iniciales y recordatorios (tras llegar al menos a un canal) */
  markSent(events) {
    const now = this.now();
    for (const e of events) {
      const entry = this.active.get(e.key);
      if (!entry || (e.type !== 'trigger' && e.type !== 'remind')) continue;
      if (e.type === 'trigger') entry.notifiedAt = now;
      entry.lastSentAt = now;
    }
    this.save();
  }

  /** De cada web, las actualizaciones instalables que aún no se han avisado (solo las webs con alguna) */
  newUpdates(sites) {
    const now = this.now();
    const fresh = [];
    for (const site of sites) {
      const updates = [];
      for (const u of site.updates ?? []) {
        if (!u.available) continue;
        const key = updateKey(site, u);
        if (this.toldUpdates.has(key)) this.toldUpdates.set(key, now);
        else updates.push(u);
      }
      if (updates.length > 0) fresh.push({ id: site.id, host: site.host, updates });
    }
    for (const [key, seen] of this.toldUpdates) if (now - seen > TOLD_UPDATE_MS) this.toldUpdates.delete(key);
    this.save();
    return fresh;
  }

  /** Las da por avisadas (tras llegar al menos a un canal) */
  markUpdatesSent(sites) {
    for (const site of sites) for (const u of site.updates) this.toldUpdates.set(updateKey(site, u), this.now());
    this.save();
  }

  list() {
    return [...this.active.values()].map((e) => ({ ...pick(e), notified: !!e.notifiedAt }));
  }

  async load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      for (const e of Array.isArray(data?.active) ? data.active : []) {
        if (typeof e?.key !== 'string' || !Number.isFinite(e.since)) continue;
        this.active.set(e.key, {
          key: e.key,
          severity: e.severity === 'critical' ? 'critical' : 'warning',
          title: String(e.title ?? e.key),
          detail: String(e.detail ?? ''),
          since: e.since,
          seen: Number.isFinite(e.seen) ? e.seen : 1,
          notifiedAt: Number.isFinite(e.notifiedAt) ? e.notifiedAt : null,
          lastSentAt: Number.isFinite(e.lastSentAt) ? e.lastSentAt : null,
        });
      }
      for (const [key, seen] of Object.entries(data?.toldUpdates ?? {})) if (Number.isFinite(seen)) this.toldUpdates.set(key, seen);
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[alerts] No se pudo leer el estado de los avisos:', err.message);
    }
  }

  /** Escritura atómica y en serie, como el histórico de métricas */
  save() {
    if (!this.file) return this.writing;
    const content = JSON.stringify({ version: 1, active: [...this.active.values()], toldUpdates: Object.fromEntries(this.toldUpdates) });
    this.writing = this.writing.then(async () => {
      try {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        await fs.writeFile(tmp, content);
        await fs.rename(tmp, this.file);
      } catch (err) {
        console.error('[alerts] No se pudo guardar el estado de los avisos:', err.message);
      }
    });
    return this.writing;
  }
}

const pick = ({ key, severity, title, detail, since }) => ({ key, severity, title, detail, since });

const iconOf = (e) => {
  if (e.type === 'trigger') return e.severity === 'critical' ? '🔴' : '🟠';
  if (e.type === 'remind') return '🔁';
  return e.outcome === 'unwatched' ? '🔕' : '✅';
};

/** Hora local del servidor, legible en español */
function formatDate(t) {
  return new Date(t).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Un solo mensaje por comprobación con todos los cambios: primero lo nuevo, luego lo que sigue
 * y al final lo resuelto y lo que ya no se vigila.
 * @returns {{ subject: string, text: string, lines: string[], hostname: string }} lines: solo los cambios, para el historial
 */
export function formatAlertMessage(events, { hostname = 'servidor', panelUrl = null, now = Date.now() } = {}) {
  const groups = {
    trigger: events.filter((e) => e.type === 'trigger'),
    remind: events.filter((e) => e.type === 'remind'),
    resolve: events.filter((e) => e.type === 'resolve' && e.outcome !== 'unwatched'),
    unwatched: events.filter((e) => e.type === 'resolve' && e.outcome === 'unwatched'),
  };
  const line = (e) => `${iconOf(e)} ${e.title}${e.detail ? ` — ${e.detail}` : ''}`;
  const sections = [];
  if (groups.trigger.length) sections.push(['Nuevo', groups.trigger.map(line)]);
  if (groups.remind.length) {
    sections.push(['Sigue igual', groups.remind.map((e) => `${line(e)} (desde ${formatDate(e.since)})`)]);
  }
  if (groups.resolve.length) sections.push(['Resuelto', groups.resolve.map(line)]);
  if (groups.unwatched.length) sections.push(['Sin vigilar', groups.unwatched.map(line)]);

  const parts = [];
  if (groups.trigger.length) parts.push(plural(groups.trigger.length, 'aviso nuevo', 'avisos nuevos'));
  if (groups.remind.length) parts.push(plural(groups.remind.length, 'pendiente', 'pendientes'));
  if (groups.resolve.length) parts.push(plural(groups.resolve.length, 'resuelto', 'resueltos'));
  if (groups.unwatched.length) parts.push(`${groups.unwatched.length} sin vigilar`);
  const subject = `[EDF Dashboard] ${hostname}: ${parts.join(', ')}`;

  const text = [
    `EDF Dashboard · ${hostname}`,
    '',
    ...sections.flatMap(([title, lines]) => [`${title}:`, ...lines, '']),
    `Comprobado el ${formatDate(now)}${panelUrl ? `\n${panelUrl}` : ''}`,
  ].join('\n');

  return { subject, text, lines: sections.flatMap(([, lines]) => lines), hostname };
}
