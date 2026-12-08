import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';

vi.mock('axios', () => ({ default: vi.fn() }));

const GB = 1024 ** 3;

/** pleskXml lee PLESK_* al cargar el módulo: hay que importarlo de nuevo tras cambiar el entorno. */
async function load(env = {}) {
  vi.stubEnv('PLESK_URL', 'https://plesk.test:8443/api/v2');
  vi.stubEnv('PLESK_USER', 'admin');
  vi.stubEnv('PLESK_PASSWORD', 'secreta');
  vi.stubEnv('PLESK_CPU_FORMAT', undefined);
  vi.stubEnv('PLESK_CPU_CORES', undefined);
  vi.stubEnv('PLESK_SERVICES_EXPECTED_STOPPED', undefined);
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  return import('../services/pleskXml.js');
}

function replyXml(body) {
  axios.mockResolvedValue({ data: `<?xml version="1.0" encoding="UTF-8"?><packet version="1.6.9.1">${body}</packet>` });
}

function statReply({ l1 = 10, l5 = 8, l15 = 5, uptime = 90061, services = '' } = {}) {
  replyXml(`<server><get><result><status>ok</status>
    <stat>
      <other><uptime>${uptime}</uptime></other>
      <load_avg><l1>${l1}</l1><l5>${l5}</l5><l15>${l15}</l15></load_avg>
      <mem><total>${16 * GB}</total><used>${4 * GB}</used></mem>
      <diskspace>
        <device><name>/</name><total>${100 * GB}</total><used>${40 * GB}</used></device>
        <device><name>/var</name><total>${50 * GB}</total><used>${10 * GB}</used></device>
      </diskspace>
    </stat>
    ${services}
  </result></get></server>`);
}

beforeEach(() => {
  axios.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('getServerStatistics', () => {
  it('convierte memoria y disco a GB, suma los discos y formatea el uptime', async () => {
    const { getServerStatistics } = await load();
    statReply();
    const stats = await getServerStatistics();
    expect(stats).toMatchObject({
      cpuUsage: 10,
      cpuUsageNote: 'exact',
      ramUsage: 4,
      ramTotal: 16,
      diskUsage: 50,
      diskTotal: 150,
      uptime: '1d 1h 1m',
    });
  });

  it('envía la petición a agent.php con las credenciales de la XML API', async () => {
    const { getServerStatistics } = await load();
    statReply();
    await getServerStatistics();
    const [request] = axios.mock.calls[0];
    expect(request.url).toBe('https://plesk.test:8443/enterprise/control/agent.php');
    expect(request.headers).toMatchObject({ HTTP_AUTH_LOGIN: 'admin', HTTP_AUTH_PASSWD: 'secreta' });
  });

  it('en formato porcentual (por defecto) limita la CPU a 100 y avisa si parece carga × 100', async () => {
    const { getServerStatistics } = await load();
    statReply({ l1: 250, l5: 180, l15: 120 });
    const stats = await getServerStatistics();
    expect(stats.cpuUsage).toBe(100);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('PLESK_CPU_FORMAT=load'));
  });

  it('con PLESK_CPU_FORMAT=load estima el uso a partir de la carga y los núcleos', async () => {
    const { getServerStatistics } = await load({ PLESK_CPU_FORMAT: 'load', PLESK_CPU_CORES: '4' });
    statReply({ l1: 200 }); // carga 2.0 en 4 núcleos → 50 %
    const stats = await getServerStatistics();
    expect(stats.cpuUsage).toBe(50);
    expect(stats.cpuUsageNote).toBe('estimated');
  });

  it('lista los servicios, omite los no instalados y respeta PLESK_SERVICES_EXPECTED_STOPPED', async () => {
    const { getServerStatistics } = await load({ PLESK_SERVICES_EXPECTED_STOPPED: 'Fail2Ban, spamassassin' });
    statReply({
      services: `<services_state>
        <srv><id>web</id><title>Servidor web</title><state>running</state></srv>
        <srv><id>fail2ban</id><title>Fail2Ban</title><state>stopped</state></srv>
        <srv><id>named</id><title>DNS</title><state>stopped</state></srv>
        <srv><id>tomcat</id><title>Tomcat</title><state>none</state></srv>
      </services_state>`,
    });
    const { services } = await getServerStatistics();
    expect(services).toEqual([
      { id: 'web', title: 'Servidor web', state: 'running', expectedStopped: false },
      { id: 'fail2ban', title: 'Fail2Ban', state: 'stopped', expectedStopped: true },
      { id: 'named', title: 'DNS', state: 'stopped', expectedStopped: false },
    ]);
  });

  it('sin services_state devuelve services: null', async () => {
    const { getServerStatistics } = await load();
    statReply();
    expect((await getServerStatistics()).services).toBeNull();
  });

  it('devuelve null sin credenciales de la XML API, sin llamar a Plesk', async () => {
    const { getServerStatistics } = await load({ PLESK_PASSWORD: '' });
    expect(await getServerStatistics()).toBeNull();
    expect(axios).not.toHaveBeenCalled();
  });

  it('devuelve null si Plesk falla o responde sin estadísticas', async () => {
    const { getServerStatistics } = await load();
    axios.mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await getServerStatistics()).toBeNull();
    replyXml('<server><get><result><status>error</status></result></get></server>');
    expect(await getServerStatistics()).toBeNull();
  });
});

function webspaceReply(id, { traffic = 0, httpdocs = 0, dbases = 0, diskLimit } = {}) {
  replyXml(`<webspace><get><result><status>ok</status><filter-id>${id}</filter-id><id>${id}</id><data>
    <gen_info><name>dominio-${id}.es</name></gen_info>
    <disk_usage><httpdocs>${httpdocs}</httpdocs><dbases>${dbases}</dbases></disk_usage>
    <stat><traffic>${traffic}</traffic></stat>
    ${diskLimit ? `<limits><overuse><disk><limit>${diskLimit}</limit></disk></overuse></limits>` : ''}
  </data></result></get></webspace>`);
}

describe('getWebspaceStats', () => {
  it('suma el disco por apartados y no redondea el tráfico', async () => {
    const { getWebspaceStats } = await load();
    webspaceReply(7, { httpdocs: 300 * 1024 ** 2, dbases: 200 * 1024 ** 2, traffic: 5 * 1024 ** 2, diskLimit: 10 * GB });
    const stats = await getWebspaceStats(7);
    expect(stats.diskUsage).toBe(500);
    expect(stats.diskQuota).toBe(10 * 1024);
    expect(stats.bandwidth).toBeCloseTo(5 / 1024, 10);
  });

  it('sin cuota informada usa el doble del uso, con un mínimo de 1 GB', async () => {
    const { getWebspaceStats } = await load();
    webspaceReply(7, { httpdocs: 100 * 1024 ** 2 });
    expect((await getWebspaceStats(7)).diskQuota).toBe(1024);
  });

  it('devuelve null si la respuesta no es ok', async () => {
    const { getWebspaceStats } = await load();
    replyXml('<webspace><get><result><status>error</status><errtext>No existe</errtext></result></get></webspace>');
    expect(await getWebspaceStats(99)).toBeNull();
  });
});

describe('getWebspaceStatsBatch', () => {
  it('los subdominios reciben las estadísticas de su suscripción padre con una sola petición', async () => {
    const { getWebspaceStatsBatch } = await load();
    webspaceReply(1, { traffic: GB });
    const map = await getWebspaceStatsBatch([
      { id: 1 },
      { id: 2, base_domain_id: 1 },
      { id: 3, base_domain_id: 1 },
    ]);
    expect(axios).toHaveBeenCalledTimes(1);
    expect([...map.keys()].sort()).toEqual(['1', '2', '3']);
    expect(map.get('3').bandwidth).toBe(1);
  });

  it('sin credenciales devuelve un mapa vacío', async () => {
    const { getWebspaceStatsBatch } = await load({ PLESK_USER: '' });
    expect((await getWebspaceStatsBatch([{ id: 1 }])).size).toBe(0);
  });
});
