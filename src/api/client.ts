import { reportApiNetworkError, reportApiResponse } from '@/lib/connection';
import { PRIMARY_SERVER_ID } from '@/lib/selectedServer';
import type { PleskServer, PleskServerInput } from '@/types/domain';

export const API_BASE = import.meta.env.VITE_API_URL || '/api';

/** Error que devuelve la API, con su código HTTP */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function fetchApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    // credentials: 'include' para enviar la autenticación Basic si VITE_API_URL es de otro origen
    res = await fetch(`${API_BASE}${path}`, { credentials: 'include', ...init });
  } catch (err) {
    reportApiNetworkError();
    throw err;
  }
  reportApiResponse(res);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(err.message || `API error ${res.status}`, res.status);
  }
  return res.json();
}

/** Añade a la ruta el servidor elegido. El principal va sin parámetro. */
const forServer = (path: string, serverId: string) =>
  serverId === PRIMARY_SERVER_ID ? path : `${path}${path.includes('?') ? '&' : '?'}server=${encodeURIComponent(serverId)}`;

// La cabecera propia impide que otra web lance cambios aprovechando la autenticación Basic (CSRF)
const change = (method: 'POST' | 'PUT' | 'DELETE', body?: unknown): RequestInit => ({
  method,
  headers: { 'X-EDF-Request': '1', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
  ...(body !== undefined && { body: JSON.stringify(body) }),
});

export interface AppConfig {
  pleskPanelBase: string | null;
  sshHost: string | null;
}

export interface AdminUser {
  id?: number;
  login: string;
  name: string;
  email: string | null;
  type: string;
  company: string | null;
}

export interface PleskClient {
  id: number;
  login?: string;
  name?: string;
  email?: string;
  type?: string;
  role?: string;
  company?: string;
}

export const api = {
  getDomains: (server: string) => fetchApi<import('@/types/domain').Domain[]>(forServer('/domains', server)),
  getServer: (server: string) => fetchApi<import('@/types/domain').ServerStats>(forServer('/server', server)),
  getServerHistory: (server: string, range: import('@/types/domain').MetricsRange) =>
    fetchApi<import('@/types/domain').MetricsHistory>(forServer(`/server/history?range=${range}`, server)),
  getServerActivity: (server: string) => fetchApi<import('@/types/domain').ServerActivity>(forServer('/server/activity', server)),
  getLogSources: (server: string) =>
    fetchApi<{ sources: import('@/types/domain').LogSource[]; remote?: boolean }>(forServer('/server/logs', server)),
  getLogTail: (server: string, id: string, lines: number) =>
    fetchApi<import('@/types/domain').LogTail>(forServer(`/server/logs/${encodeURIComponent(id)}?lines=${lines}`, server)),
  getConfig: (server: string) => fetchApi<AppConfig>(forServer('/config', server)),
  getWordPress: (server: string) => fetchApi<import('@/types/domain').WordPressStatus>(forServer('/server/wordpress', server)),
  scanWordPress: (server: string) =>
    fetchApi<{ started: boolean; status: import('@/types/domain').WordPressStatus }>(forServer('/server/wordpress/scan', server), change('POST')),
  getPlugins: (server: string) => fetchApi<import('@/types/domain').PluginsStatus>(forServer('/server/wordpress/plugins', server)),
  searchPlugins: (server: string, q: string) =>
    fetchApi<import('@/types/domain').PluginSearchResult>(forServer(`/server/wordpress/plugins/search?q=${encodeURIComponent(q)}`, server)),
  refreshPlugins: (server: string) => fetchApi<{ refreshing: boolean }>(forServer('/server/wordpress/plugins/refresh', server), change('POST')),
  /** Sube el ZIP tal cual (sin multipart); el nombre va en una cabecera */
  uploadPlugin: (server: string, file: File) =>
    fetchApi<import('@/types/domain').PluginUpload>(forServer('/server/wordpress/plugins/upload', server), {
      method: 'POST',
      headers: { 'X-EDF-Request': '1', 'Content-Type': 'application/zip', 'X-File-Name': encodeURIComponent(file.name) },
      body: file,
    }),
  updatePlugin: (server: string, body: import('@/types/domain').PluginUpdateRequest) =>
    fetchApi<import('@/types/domain').PluginJob>(forServer('/server/wordpress/plugins/update', server), change('POST', body)),
  getUser: (server: string) => fetchApi<AdminUser>(forServer('/user', server)),
  getClients: (server: string) => fetchApi<PleskClient[]>(forServer('/clients', server)),
  getAlerts: () => fetchApi<import('@/types/domain').AlertsStatus>(`/alerts`),
  sendTestAlert: () =>
    fetchApi<{ results: import('@/types/domain').AlertSendResult[] }>(`/alerts/test`, change('POST')),
  getServers: () => fetchApi<{ servers: PleskServer[] }>(`/servers`),
  saveServer: (id: string | null, input: PleskServerInput) =>
    fetchApi<{ server: PleskServer }>(id ? `/servers/${encodeURIComponent(id)}` : '/servers', change(id ? 'PUT' : 'POST', input)),
  deleteServer: (id: string) => fetchApi<{ ok: true }>(`/servers/${encodeURIComponent(id)}`, change('DELETE')),
};
