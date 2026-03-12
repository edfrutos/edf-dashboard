const API_BASE = import.meta.env.VITE_API_URL || '/api';

async function fetchApi<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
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
  getConfig: () => fetchApi<AppConfig>(`/config`),
  getUser: () => fetchApi<AdminUser>(`/user`),
  getClients: () => fetchApi<PleskClient[]>(`/clients`),
};
