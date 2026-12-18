import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { MAX_LINE_LENGTH, MAX_TAIL_BYTES, getLogSources, lineLevel, tailFile } from '../services/logFiles.js';

let dir;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'logs-'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('getLogSources', () => {
  it('lee nombre=ruta separados por comas y numera las fuentes', () => {
    expect(getLogSources({ LOG_FILES: ' nginx = /var/log/nginx/error.log , Plesk=/var/log/plesk/panel.log' })).toEqual([
      { id: '1', name: 'nginx', path: '/var/log/nginx/error.log' },
      { id: '2', name: 'Plesk', path: '/var/log/plesk/panel.log' },
    ]);
  });

  it('sin nombre usa el del fichero', () => {
    expect(getLogSources({ LOG_FILES: '/var/log/syslog' })).toEqual([{ id: '1', name: 'syslog', path: '/var/log/syslog' }]);
  });

  it('ignora rutas relativas y entradas vacías', () => {
    expect(getLogSources({ LOG_FILES: 'malo=../../etc/passwd,,bueno=/var/log/a.log' })).toEqual([
      { id: '1', name: 'bueno', path: '/var/log/a.log' },
    ]);
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('sin LOG_FILES no hay fuentes', () => {
    expect(getLogSources({})).toEqual([]);
  });
});

describe('lineLevel', () => {
  it.each([
    ['2026/12/18 10:00:01 [error] 123#0: *1 open() failed', 'error'],
    ['[Thu Dec 18 10:00:01 2026] [php:error] [pid 1] PHP Fatal error: x', 'error'],
    ['2026/12/18 10:00:01 [crit] 1#0: SSL_do_handshake() failed', 'error'],
    ['[2026-12-18 10:00:01.123] 1:abc ERR [panel] fallo', 'error'],
    ['2026/12/18 10:00:01 [warn] 1#0: conflicting server name', 'warning'],
    ['PHP Warning:  Undefined variable $x', 'warning'],
    ['2026/12/18 10:00:01 [notice] 1#0: signal process started', 'info'],
    ['GET /error_log HTTP/1.1 200', 'info'],
  ])('%s → %s', (text, level) => {
    expect(lineLevel(text)).toBe(level);
  });
});

describe('tailFile', () => {
  it('devuelve las últimas líneas, la más reciente primero, con su nivel', async () => {
    const file = path.join(dir, 'error.log');
    await fs.writeFile(file, 'uno [warn]\ndos\ntres [error]\n');
    const result = await tailFile(file, 2);
    expect(result).toMatchObject({ available: true, truncated: true, size: 28 });
    expect(result.lines).toEqual([
      { text: 'tres [error]', level: 'error' },
      { text: 'dos', level: 'info' },
    ]);
  });

  it('un fichero vacío (recién rotado) no tiene líneas', async () => {
    const file = path.join(dir, 'vacio.log');
    await fs.writeFile(file, '');
    expect(await tailFile(file)).toMatchObject({ available: true, truncated: false, lines: [] });
  });

  it('en ficheros grandes lee solo el final y descarta la primera línea cortada', async () => {
    const file = path.join(dir, 'grande.log');
    const line = 'x'.repeat(99);
    const count = Math.ceil((MAX_TAIL_BYTES * 2) / 100);
    await fs.writeFile(file, Array.from({ length: count }, (_, i) => `${i} ${line}`).join('\n') + '\nultima\n');
    const result = await tailFile(file, 1000);
    expect(result.truncated).toBe(true);
    expect(result.lines[0].text).toBe('ultima');
    // Todas las líneas son completas: empiezan por su número
    expect(result.lines.slice(1).every((l) => /^\d+ x+$/.test(l.text))).toBe(true);
  });

  it('recorta las líneas muy largas', async () => {
    const file = path.join(dir, 'largo.log');
    await fs.writeFile(file, 'a'.repeat(MAX_LINE_LENGTH + 10));
    const [line] = (await tailFile(file)).lines;
    expect(line.text).toHaveLength(MAX_LINE_LENGTH + 1);
    expect(line.text.endsWith('…')).toBe(true);
  });

  it('explica si el fichero no existe o es un directorio', async () => {
    expect(await tailFile(path.join(dir, 'no.log'))).toEqual({ available: false, reason: 'not_found', message: 'El fichero no existe' });
    expect(await tailFile(dir)).toMatchObject({ available: false, reason: 'not_file' });
  });

  it.skipIf(process.getuid?.() === 0)('explica si falta permiso de lectura', async () => {
    const file = path.join(dir, 'privado.log');
    await fs.writeFile(file, 'secreto');
    await fs.chmod(file, 0o000);
    expect(await tailFile(file)).toMatchObject({ available: false, reason: 'permission' });
  });
});
