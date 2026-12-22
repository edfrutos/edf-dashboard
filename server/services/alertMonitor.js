/**
 * Une las piezas de los avisos: escucha el muestreo del servidor (cada 5 min), comprueba los
 * certificados cada pocas horas, decide qué contar (AlertTracker) y lo envía por los canales.
 */
import os from 'os';
import { AlertTracker, evaluateServer, evaluateSsl, evaluateWordPress, formatAlertMessage, getAlertSettings } from './alerts.js';
import { AlertHistory } from './alertHistory.js';
import { sendToAll } from './notifiers.js';

const HOUR_MS = 60 * 60 * 1000;
/** Los certificados cambian poco y comprobarlos conecta con cada dominio: cada 6 h basta */
export const SSL_CHECK_INTERVAL_MS = 6 * HOUR_MS;
/** Primera comprobación de SSL poco después de arrancar, sin competir con el arranque */
const SSL_FIRST_CHECK_MS = 2 * 60 * 1000;
/** Mínimo entre dos mensajes de prueba (el botón no debe poder inundar el chat ni el correo) */
export const TEST_COOLDOWN_MS = 30 * 1000;

export class AlertMonitor {
  /**
   * @param {object} opts
   * @param {Array} opts.channels canales de notifiers.js
   * @param {() => Promise<Array>} opts.fetchDomains dominios con su SSL (para los certificados)
   * @param {object} [opts.settings] getAlertSettings()
   * @param {string|null} [opts.stateFile] JSON con el estado; null = solo en memoria
   * @param {string|null} [opts.historyFile] JSON con los últimos mensajes; null = solo en memoria
   * @param {AlertHistory} [opts.history] historial compartido con otros monitores (varios servidores)
   */
  constructor({ channels, fetchDomains, settings = getAlertSettings(), stateFile = null, historyFile = null, history = null, now = () => Date.now() }) {
    this.channels = channels;
    this.fetchDomains = fetchDomains;
    this.settings = settings;
    this.now = now;
    this.tracker = new AlertTracker({ file: stateFile, now, remindMs: settings.remindHours * HOUR_MS });
    this.hostname = os.hostname();
    this.serverChecks = false;
    this.wordpressChecks = false;
    this.lastSslCheckAt = null;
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

  /** Resultado de WordPressScanner: si la comprobación falló no se sabe nada nuevo y todo sigue como estaba */
  handleWordPressResult(result) {
    if (!result?.ok) return Promise.resolve();
    return this.serial(() => this.dispatch(this.tracker.update(evaluateWordPress(result, this.tracker.list()))));
  }

  checkSsl() {
    return this.serial(async () => {
      let domains;
      try {
        domains = await this.fetchDomains();
      } catch (err) {
        // Sin la lista no se sabe nada de los certificados: se deja todo como estaba
        console.error('[alerts] No se pudieron comprobar los certificados:', err.message);
        return;
      }
      this.lastSslCheckAt = this.now();
      await this.dispatch(this.tracker.update(evaluateSsl(domains, this.settings, this.now())));
    });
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
    if (wordpress?.configured) {
      this.unsubscribers.push(wordpress.onScan((result) => this.handleWordPressResult(result)));
      this.wordpressChecks = true;
    }
    const first = setTimeout(() => this.checkSsl(), SSL_FIRST_CHECK_MS);
    const every = setInterval(() => this.checkSsl(), SSL_CHECK_INTERVAL_MS);
    for (const t of [first, every]) t.unref?.();
    this.timers.push(first, every);
  }

  stop() {
    for (const unsubscribe of this.unsubscribers ?? []) unsubscribe();
    this.unsubscribers = [];
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
