import { describe, it, expect } from 'vitest';
import { serverCsvFilename, serverStatsRows, serverStatsToCsv } from '@/lib/serverCsv';
import type { ServerStats } from '@/types/domain';

const now = new Date(2026, 11, 8, 9, 5);

const stats: ServerStats = {
  cpuUsage: 23.5,
  cpuUsageNote: 'estimated',
  ramUsage: 6.2,
  ramTotal: 16,
  diskUsage: 180,
  diskTotal: 500,
  uptime: '45 días, 12 horas',
  hostname: 'srv.ejemplo.es',
  os: 'Ubuntu 22.04 LTS',
  pleskVersion: 'Plesk Obsidian 18.0.60',
  services: [
    { id: 'web', title: 'Web Server (Apache)', state: 'running' },
    { id: 'smtp', title: 'SMTP Server (Postfix)', state: 'stopped' },
    { id: 'fail2ban', title: 'Fail2ban', state: 'stopped', expectedStopped: true },
  ],
};

function lines(csv: string) {
  return csv.replace(/^\uFEFF/, '').trim().split('\r\n');
}

describe('serverStatsToCsv', () => {
  it('una métrica por fila, con unidades y coma decimal', () => {
    const l = lines(serverStatsToCsv(stats, now));
    expect(l[0]).toBe('Apartado;Métrica;Valor;Unidad');
    expect(l).toContain('General;Fecha de exportación;2026-12-08 09:05;');
    expect(l).toContain('General;Servidor;srv.ejemplo.es;');
    expect(l).toContain('CPU;Uso;23,5;%');
    expect(l).toContain('CPU;Medición;Estimada (load average);');
    expect(l).toContain('Memoria;Usada;6,2;GB');
    expect(l).toContain('Memoria;Uso;38,8;%');
    expect(l).toContain('Disco;Uso;36;%');
  });

  it('lista los servicios y distingue los detenidos a propósito', () => {
    const l = lines(serverStatsToCsv(stats, now));
    expect(l).toContain('Servicios;Web Server (Apache);En marcha;');
    expect(l).toContain('Servicios;SMTP Server (Postfix);Detenido;');
    expect(l).toContain('Servicios;Fail2ban;Detenido (a propósito);');
  });

  it('deja vacías las métricas que Plesk no da, sin inventar ceros', () => {
    const partial: ServerStats = {
      ...stats,
      cpuUsage: null,
      cpuUsageNote: null,
      ramUsage: null,
      ramTotal: null,
      diskUsage: 10,
      diskTotal: 0,
      uptime: null,
      services: null,
    };
    const l = lines(serverStatsToCsv(partial, now));
    expect(l).toContain('CPU;Uso;;%');
    expect(l.some((x) => x.startsWith('CPU;Medición'))).toBe(false);
    expect(l).toContain('Memoria;Uso;;%');
    expect(l).toContain('Disco;Uso;;%');
    expect(l).toContain('General;Tiempo activo;;');
    expect(serverStatsRows(partial, now).some((r) => r.section === 'Servicios')).toBe(false);
  });

  it('neutraliza nombres de servicio que parecen fórmulas', () => {
    const evil: ServerStats = { ...stats, services: [{ id: 'x', title: '=cmd()', state: 'running' }] };
    expect(lines(serverStatsToCsv(evil, now))).toContain("Servicios;'=cmd();En marcha;");
  });
});

describe('serverCsvFilename', () => {
  it('usa la fecha local y marca los datos de ejemplo', () => {
    expect(serverCsvFilename(now)).toBe('servidor-2026-12-08.csv');
    expect(serverCsvFilename(now, true)).toBe('servidor-ejemplo-2026-12-08.csv');
  });
});
