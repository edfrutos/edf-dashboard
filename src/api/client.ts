import { reportApiNetworkError, reportApiResponse } from '@/lib/connection';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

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
    throw new Error(err.message || `API error ${res.status}`);
  }
  return res.json();
}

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
  getDomains: () => fetchApi<import('@/types/domain').Domain[]>(`/domains`),
  getServer: () => fetchApi<import('@/types/domain').ServerStats>(`/server`),
  getServerHistory: (range: import('@/types/domain').MetricsRange) =>
    fetchApi<import('@/types/domain').MetricsHistory>(`/server/history?range=${range}`),
  getServerActivity: () => fetchApi<import('@/types/domain').ServerActivity>(`/server/activity`),
  getLogSources: () => fetchApi<{ sources: import('@/types/domain').LogSource[] }>(`/server/logs`),
  getLogTail: (id: string, lines: number) =>
    fetchApi<import('@/types/domain').LogTail>(`/server/logs/${encodeURIComponent(id)}?lines=${lines}`),
  getConfig: () => fetchApi<AppConfig>(`/config`),
  getUser: () => fetchApi<AdminUser>(`/user`),
  getClients: () => fetchApi<PleskClient[]>(`/clients`),
  getAlerts: () => fetchApi<import('@/types/domain').AlertsStatus>(`/alerts`),
  // La cabecera propia impide que otra web dispare la prueba aprovechando la autenticación Basic (CSRF)
  sendTestAlert: () =>
    fetchApi<{ results: import('@/types/domain').AlertSendResult[] }>(`/alerts/test`, {
      method: 'POST',
      headers: { 'X-EDF-Request': '1' },
    }),
};
