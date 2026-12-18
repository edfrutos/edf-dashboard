/**
 * Lectura de los últimos registros (logs) del servidor. La API de Plesk no los expone, así que se
 * leen los ficheros directamente: solo sirve si el panel corre en el mismo servidor que Plesk.
 *
 * Solo se leen los ficheros que el administrador enumera en LOG_FILES (nunca una ruta que llegue
 * del navegador): `Nombre=/ruta/al/fichero`, separados por comas. P. ej.:
 *   LOG_FILES=nginx=/var/log/nginx/error.log,Plesk=/var/log/plesk/panel.log
 */
import fs from 'fs/promises';
import path from 'path';

/** Se leen como mucho los últimos 256 KiB: suficiente para cientos de líneas sin cargar logs de GB */
export const MAX_TAIL_BYTES = 256 * 1024;
export const MAX_LINE_LENGTH = 2000;
export const DEFAULT_LINES = 200;
export const MAX_LINES = 1000;

/**
 * Fuentes configuradas en LOG_FILES. Las entradas sin ruta absoluta se ignoran con un aviso.
 * @returns {Array<{id: string, name: string, path: string}>}
 */
export function getLogSources(env = process.env) {
  const sources = [];
  for (const raw of (env.LOG_FILES || '').split(',')) {
    const entry = raw.trim();
    if (!entry) continue;
    const eq = entry.indexOf('=');
    const name = (eq > 0 ? entry.slice(0, eq) : path.basename(entry)).trim();
    const file = (eq > 0 ? entry.slice(eq + 1) : entry).trim();
    if (!path.isAbsolute(file)) {
      console.warn(`[logs] LOG_FILES: se ignora «${entry}» (la ruta tiene que ser absoluta)`);
      continue;
    }
    // El id es la posición: no revela la ruta en la URL y no depende de caracteres raros del nombre
    sources.push({ id: String(sources.length + 1), name: name || path.basename(file), path: file });
  }
  return sources;
}

/** Nivel de una línea según las marcas de nginx, Apache, PHP y Plesk */
export function lineLevel(text) {
  if (/\[(?:\w+:)?(?:emerg|alert|crit|error)\]|\b(?:fatal|error|err|critical|emerg)\b/i.test(text)) return 'error';
  if (/\[(?:\w+:)?warn(?:ing)?\]|\bwarn(?:ing)?\b/i.test(text)) return 'warning';
  return 'info';
}

/** Mensaje comprensible para los errores de lectura más habituales */
function readError(err) {
  switch (err.code) {
    case 'ENOENT':
      return { reason: 'not_found', message: 'El fichero no existe' };
    case 'EACCES':
    case 'EPERM':
      return { reason: 'permission', message: 'El usuario del panel no tiene permiso de lectura' };
    case 'EISDIR':
      return { reason: 'not_file', message: 'La ruta es un directorio, no un fichero' };
    default:
      return { reason: 'error', message: err.message };
  }
}

/**
 * Últimas `lines` líneas de un fichero, la más reciente primero.
 * @returns {Promise<{available: true, size: number, modifiedAt: number, truncated: boolean, lines: Array<{text: string, level: string}>}
 *   | {available: false, reason: string, message: string}>}
 */
export async function tailFile(file, lines = DEFAULT_LINES) {
  let handle;
  try {
    handle = await fs.open(file, 'r');
    const stat = await handle.stat();
    if (!stat.isFile()) return { available: false, ...readError({ code: 'EISDIR' }) };
    const length = Math.min(stat.size, MAX_TAIL_BYTES);
    const start = stat.size - length;
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);

    let all = buffer.toString('utf8').split(/\r?\n/);
    // Si no se leyó desde el principio, la primera línea puede estar cortada
    if (start > 0) all = all.slice(1);
    if (all.at(-1) === '') all.pop();
    const selected = all.slice(-lines).reverse();
    return {
      available: true,
      size: stat.size,
      modifiedAt: stat.mtimeMs,
      // Hay más líneas que no se devuelven (más antiguas que el trozo leído o que el límite)
      truncated: start > 0 || all.length > lines,
      lines: selected.map((text) => {
        const clipped = text.length > MAX_LINE_LENGTH ? `${text.slice(0, MAX_LINE_LENGTH)}…` : text;
        return { text: clipped, level: lineLevel(clipped) };
      }),
    };
  } catch (err) {
    return { available: false, ...readError(err) };
  } finally {
    await handle?.close();
  }
}
