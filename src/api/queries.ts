import { useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRIMARY_SERVER_ID, getSelectedServer, selectServer, subscribeSelectedServer } from '@/lib/selectedServer';
import { api } from './client';
import type { MetricsRange, PleskServerInput } from '@/types/domain';

/** Intervalo de refresco automático para datos en vivo (5 min). Un valor bajo puede hacer que Fail2Ban o Imunify360 bloqueen la IP del dashboard. */
const REFRESH_INTERVAL = 5 * 60 * 1000;

export function useForceMockData() {
  return typeof window !== 'undefined' && sessionStorage.getItem('useMockData') === 'true';
}

/** Servidores del panel: el del .env y los añadidos en Configuración */
export function useServers() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['servers', forceMock],
    queryFn: async () => (await api.getServers()).servers,
    staleTime: 60 * 1000,
    enabled: !forceMock,
    retry: 1,
  });
}

/**
 * Servidor que se está viendo. Si el guardado ya no existe (borrado desde otro navegador), el primero.
 * Todas las consultas que dependen del servidor lo llevan en su clave: cambiar de uno a otro nunca
 * mezcla sus datos.
 */
export function useServerId() {
  const stored = useSyncExternalStore(subscribeSelectedServer, getSelectedServer);
  const { data } = useServers();
  if (!Array.isArray(data) || data.length === 0 || data.some((s) => s.id === stored)) return stored;
  return data[0].id;
}

export function useSaveServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: PleskServerInput }) => api.saveServer(id, input),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useDeleteServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteServer(id),
    onSuccess: async (_, id) => {
      if (getSelectedServer() === id) selectServer(PRIMARY_SERVER_ID);
      await queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

export function useDomains() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['domains', forceMock, serverId],
    queryFn: () => api.getDomains(serverId),
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

export function useConfig() {
  const serverId = useServerId();
  return useQuery({
    queryKey: ['config', serverId],
    queryFn: () => api.getConfig(serverId),
    staleTime: 5 * 60 * 1000,
  });
}

export function useServerStats() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['server', forceMock, serverId],
    queryFn: () => api.getServer(serverId),
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Histórico de CPU, RAM y disco que guarda el backend (no consulta Plesk: lee lo ya muestreado) */
export function useServerHistory(range: MetricsRange) {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['server-history', range, forceMock, serverId],
    queryFn: () => api.getServerHistory(serverId, range),
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Últimas acciones del Registro de acciones de Plesk (quién cambió qué y desde dónde) */
export function useServerActivity() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['server-activity', forceMock, serverId],
    queryFn: () => api.getServerActivity(serverId),
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Ficheros de log configurados en el backend (LOG_FILES) */
export function useLogSources() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['log-sources', forceMock, serverId],
    queryFn: () => api.getLogSources(serverId),
    staleTime: 5 * 60 * 1000,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Últimas líneas de un log. Se leen del disco del servidor, no de Plesk: no cuentan para Fail2Ban */
export function useLogTail(id: string | null, lines: number) {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['log-tail', id, lines, forceMock, serverId],
    queryFn: () => api.getLogTail(serverId, id!, lines),
    staleTime: 30 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock && id !== null,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

export function useUser() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['user', forceMock, serverId],
    queryFn: () => api.getUser(serverId),
    staleTime: 5 * 60 * 1000,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

export function useClients() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['clients', forceMock, serverId],
    queryFn: () => api.getClients(serverId),
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Estado de los avisos por correo y Telegram (sin datos de ejemplo: con ellos no hay servidor que vigilar) */
export function useAlertsStatus() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['alerts', forceMock],
    queryFn: api.getAlerts,
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: 1,
  });
}

export function useSendTestAlert() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.sendTestAlert,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['alerts'] }),
  });
}

/** Vulnerabilidades de los WordPress del servidor elegido (sin datos de ejemplo). Mientras comprueba, pregunta cada 15 s (no toca Plesk: solo lee el último resultado). */
export function useWordPressStatus() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['wordpress', serverId],
    queryFn: () => api.getWordPress(serverId),
    staleTime: 60 * 1000,
    refetchInterval: (query) => (forceMock ? false : query.state.data?.scanning ? 15 * 1000 : REFRESH_INTERVAL),
    enabled: !forceMock,
    retry: 1,
  });
}

/** Lista de plugins, subida de ZIP y última actualización. Mientras algo está en marcha, pregunta cada 3 s (no toca Plesk). */
export function usePluginsStatus() {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['wp-plugins', serverId],
    queryFn: () => api.getPlugins(serverId),
    staleTime: 30 * 1000,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (forceMock) return false;
      return data?.refreshing || (data?.job && !data.job.finishedAt) ? 3 * 1000 : REFRESH_INTERVAL;
    },
    enabled: !forceMock,
    retry: 1,
  });
}

/** Busca en la última lista leída (no pregunta a Plesk). Se repite al cambiar la lista. */
export function usePluginSearch(q: string, inventoryAt: number | null | undefined) {
  const serverId = useServerId();
  const forceMock = useForceMockData();
  const term = q.trim();
  return useQuery({
    queryKey: ['wp-plugins-search', serverId, term, inventoryAt ?? null],
    queryFn: () => api.searchPlugins(serverId, term),
    enabled: !forceMock && term.length >= 2 && !!inventoryAt,
    staleTime: Infinity,
    placeholderData: (prev) => prev,
  });
}

export function useRefreshPlugins() {
  const serverId = useServerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.refreshPlugins(serverId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['wp-plugins', serverId] }),
  });
}

export function useUploadPlugin() {
  const serverId = useServerId();
  return useMutation({ mutationFn: (file: File) => api.uploadPlugin(serverId, file) });
}

export function useUpdatePlugin() {
  const serverId = useServerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: import('@/types/domain').PluginUpdateRequest) => api.updatePlugin(serverId, body),
    onSuccess: (job) =>
      queryClient.setQueryData(['wp-plugins', serverId], (old: import('@/types/domain').PluginsStatus | undefined) => (old ? { ...old, job } : old)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['wp-plugins', serverId] }),
  });
}

export function useScanWordPress() {
  const serverId = useServerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.scanWordPress(serverId),
    onSuccess: ({ status }) => queryClient.setQueryData(['wordpress', serverId], status),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['wordpress', serverId] }),
  });
}
