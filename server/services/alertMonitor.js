/**
 * Une las piezas de los avisos: escucha el muestreo del servidor (cada 5 min), comprueba los
 * certificados cada pocas horas y las webs cada 5 min, decide qué contar (AlertTracker) y lo envía por los canales.
 */
import os from 'os';
import {
  AlertTracker,
  evaluateServer,
  evaluateSsl,
  evaluateWebs,
  evaluateWordPress,
  evaluateWordPressSites,
  formatAlertMessage,
  formatUpdates,
  getAlertSettings,
  mergeEvaluations,
} from './alerts.js';
import { AlertHistory } from './alertHistory.js';
import { sendToAll } from './notifiers.js';
import { WEB_CHECK_INTERVAL_MS, checkWebs, webTargets } from './webCheck.js';

const HOUR_MS = 60 * 60 * 1000;
/** Los certificados cambian poco y comprobarlos conecta con cada dominio: cada 6 h basta */
export const SSL_CHECK_INTERVAL_MS = 6 * HOUR_MS;
/** Primera comprobación de SSL poco después de arrancar, sin competir con el arranque */
const SSL_FIRST_CHECK_MS = 2 * 60 * 1000;
/** La de las webs, después: necesita los dominios que lee la de SSL */
const WEB_FIRST_CHECK_MS = 4 * 60 * 1000;
/** Mínimo entre dos mensajes de prueba (el botón no debe poder inundar el chat ni el correo) */
export const TEST_COOLDOWN_MS = 30 * 1000;

export class AlertMonitor {
  /**
   * @param {object} opts
   * @param {Array} opts.channels canales de notifiers.js
   * @param {() => Promise<Array>} opts.fetchDomains dominios con su SSL (para los certificados)
   * @param {() => Promise<object|null>} [opts.fetchPanelCert] certificado del propio Plesk (getPanelCertificate)
   * @param {(targets: Array) => Promise<Array>} [opts.probeWebs] comprueba si responden las webs
   * @param {object} [opts.settings] getAlertSettings()
   * @param {string|null} [opts.stateFile] JSON con el estado; null = solo en memoria
   * @param {string|null} [opts.historyFile] JSON con los últimos mensajes; null = solo en memoria
   * @param {AlertHistory} [opts.history] historial compartido con otros monitores (varios servidores)
   */
  constructor({ channels, fetchDomains, fetchPanelCert = async () => null, probeWebs = checkWebs, settings = getAlertSettings(), stateFile = null, historyFile = null, history = null, now = () => Date.now() }) {
    this.channels = channels;
    this.fetchDomains = fetchDomains;
    this.fetchPanelCert = fetchPanelCert;
    this.probeWebs = probeWebs;
    this.settings = settings;
    this.now = now;
    this.tracker = new AlertTracker({ file: stateFile, now, remindMs: settings.remindHours * HOUR_MS });
    this.hostname = os.hostname();
    this.serverChecks = false;
    this.wordpressChecks = false;
    this.lastSslCheckAt = null;
    /** Últimos dominios leídos (con la comprobación de SSL): de ahí salen las webs que se vigilan */
    this.domains = null;
    this.wordpress = null;
    /** { at, checked } de la última comprobación de las webs */
    this.lastWebCheck = null;
    this.webInflight = null;
    this.stopped = false;
    this.history = history ?? new AlertHistory({ file: historyFile });
    this.ownsHistory = !history;
    this.lastTestAt = 0;
    this.timers = [];
    this.queue = Promise.resolve();
  }

  get enabled() {
    return this.channels.length > 0;
  }

  /** Las comprobaciones se procesan en serie: dos a la vez podrían avisar dos veces de lo mismo */
  serial(task) {
    this.queue = this.queue.then(task).catch((err) => console.error('[alerts] Error:', err.message));
    return this.queue;
  }

  handleServerResult(result) {
    if (result?.ok && result.stats?.hostname && result.stats.hostname !== 'Unknown') this.hostname = result.stats.hostname;
    return this.serial(() =>
      this.dispatch(this.tracker.update(evaluateServer(result, this.settings, (key) => this.tracker.has(key)))),
    );
  }

  /**
   * Resultado de WordPressScanner. Si no se pudo leer ni la lista de webs, todo sigue como estaba; si solo
   * faltó la base de fallos (ok: false con `sites`), se cuenta lo demás: webs con errores y actualizaciones.
   */
  handleWordPressResult(result) {
    if (!Array.isArray(result?.sites)) return Promise.resolve();
    return this.serial(async () => {
      const active = this.tracker.list();
      const evaluations = [evaluateWordPressSites(result, active)];
      if (result.ok) evaluations.unshift(evaluateWordPress(result, active));
      await this.dispatch(this.tracker.update(mergeEvaluations(evaluations)));
      if (this.settings.wpUpdates) await this.notifyUpdates(result.sites);
    });
  }

  /** Cada actualización se cuenta una vez; si el mensaje no llega, se reintenta en la siguiente revisión */
  async notifyUpdates(sites) {
    const fresh = this.tracker.newUpdates(sites);
    if (fresh.length === 0) return;
    const { title, lines } = formatUpdates(fresh);
    const results = await this.sendNotice(title, lines);
    if (results?.some((r) => r.ok)) this.tracker.markUpdatesSent(fresh);
  }

  checkSsl() {
    return this.serial(async () => {
      const evaluations = [];
      // El de Plesk primero y por su cuenta: si está vencido, la lista de dominios puede fallar por eso
      try {
        const panel = await this.fetchPanelCert();
        if (panel) evaluations.push(evaluateSsl([panel], this.settings, this.now(), 'panelssl'));
      } catch (err) {
        console.error('[alerts] No se pudo comprobar el certificado de Plesk:', err.message);
      }
      try {
        const domains = await this.fetchDomains();
        this.domains = domains;
        this.lastSslCheckAt = this.now();
        evaluations.push(evaluateSsl(domains, this.settings, this.now()));
      } catch (err) {
        // Sin la lista no se sabe nada de los certificados de las webs: se dejan como estaban
        console.error('[alerts] No se pudieron comprobar los certificados:', err.message);
      }
      if (evaluations.length > 0) await this.dispatch(this.tracker.update(mergeEvaluations(evaluations)));
    });
  }

  /** Una a la vez. Las peticiones van fuera de la cola: con webs que no contestan tardan, y no deben frenar el resto */
  checkWebs() {
    if (!this.webInflight) {
      this.webInflight = this.runWebChecks()
        .catch((err) => console.error('[alerts] No se pudieron comprobar las webs:', err.message))
        .finally(() => {
          this.webInflight = null;
        });
    }
    return this.webInflight;
  }

  async runWebChecks() {
    // Plesk no respondía al arrancar: se vuelve a pedir la lista en vez de esperar a la próxima de SSL
    if (!this.domains) await this.checkSsl();
    if (!this.domains || this.stopped) return;
    const results = await this.probeWebs(webTargets(this.domains, this.wordpress?.sites ?? [], this.settings.webExclude));
    if (this.stopped) return;
    this.lastWebCheck = { at: this.now(), checked: results.length };
    await this.serial(() => this.dispatch(this.tracker.update(evaluateWebs(results))));
  }

  async dispatch(events) {
    if (events.length === 0) return;
    const message = formatAlertMessage(events, { hostname: this.hostname, panelUrl: this.settings.panelUrl, now: this.now() });
    const results = await sendToAll(this.channels, message);
    this.history.add({ at: this.now(), kind: 'alert', host: this.hostname, lines: message.lines, results });
    // Si no llegó por ningún canal, los avisos nuevos quedan pendientes y se reintentan en la siguiente comprobación
    if (results.some((r) => r.ok)) this.tracker.markSent(events);
  }

  /**
   * Aviso de algo hecho desde el panel (p. ej. instalar un plugin): si alguien entrara en el panel y lo
   * usara, te enterarías. Sin canales no hace nada.
   */
  async sendNotice(title, lines) {
    if (!this.enabled) return null;
    const all = [title, ...lines];
    const results = await sendToAll(this.channels, {
      subject: `[EDF Dashboard] ${this.hostname}: ${title}`,
      hostname: this.hostname,
      lines: all,
      text: [`EDF Dashboard · ${this.hostname}`, '', `${title}:`, ...lines].join('\n'),
    });
    this.history.add({ at: this.now(), kind: 'alert', host: this.hostname, lines: all, results });
    return results;
  }

  /** @returns {Promise<{ results?: Array, retryInMs?: number }>} */
  async sendTest() {
    const wait = this.lastTestAt + TEST_COOLDOWN_MS - this.now();
    if (wait > 0) return { retryInMs: wait };
    this.lastTestAt = this.now();
    const results = await sendToAll(this.channels, {
      subject: `[EDF Dashboard] ${this.hostname}: mensaje de prueba`,
      hostname: this.hostname,
      text: `EDF Dashboard · ${this.hostname}\n\n✅ Mensaje de prueba: los avisos llegan por este canal.\n\nEnviado desde la página Configuración del panel.`,
    });
    this.history.add({ at: this.now(), kind: 'test', lines: ['Mensaje de prueba'], results });
    return { results };
  }

  status() {
    return {
      enabled: this.enabled,
      channels: this.channels.map((c) => ({ name: c.name, target: c.target })),
      settings: {
        diskPercent: this.settings.diskPercent,
        ramPercent: this.settings.ramPercent,
        sslDays: this.settings.sslDays,
        remindHours: this.settings.remindHours,
      },
      serverChecks: this.serverChecks,
      wordpressChecks: this.wordpressChecks,
      lastSslCheckAt: this.lastSslCheckAt,
      webChecks: this.settings.webChecks,
      lastWebCheck: this.lastWebCheck,
      history: this.history.list(),
      active: this.tracker.list(),
    };
  }

  /**
   * Arranca las comprobaciones: el servidor con cada muestreo (si el muestreador funciona), los
   * certificados cada SSL_CHECK_INTERVAL_MS y los WordPress con cada comprobación de su escáner.
   */
  async start({ sampler = null, serverChecks = false, wordpress = null } = {}) {
    await Promise.all([this.tracker.load(), this.ownsHistory && this.history.load()]);
    this.unsubscribers = [];
    if (sampler && serverChecks) {
      this.unsubscribers.push(sampler.onTick((result) => this.handleServerResult(result)));
      this.serverChecks = true;
    }
    this.wordpress = wordpress;
    if (wordpress?.configured) {
      this.unsubscribers.push(wordpress.onScan((result) => this.handleWordPressResult(result)));
      this.wordpressChecks = true;
    }
    const first = setTimeout(() => this.checkSsl(), SSL_FIRST_CHECK_MS);
    const every = setInterval(() => this.checkSsl(), SSL_CHECK_INTERVAL_MS);
    for (const t of [first, every]) t.unref?.();
    this.timers.push(first, every);
    if (this.settings.webChecks) {
      const firstWeb = setTimeout(() => this.checkWebs(), WEB_FIRST_CHECK_MS);
      const everyWeb = setInterval(() => this.checkWebs(), WEB_CHECK_INTERVAL_MS);
      for (const t of [firstWeb, everyWeb]) t.unref?.();
      this.timers.push(firstWeb, everyWeb);
    }
  }

  stop() {
    this.stopped = true;
    for (const unsubscribe of this.unsubscribers ?? []) unsubscribe();
    this.unsubscribers = [];
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
