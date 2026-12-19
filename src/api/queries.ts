import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { MetricsRange } from '@/types/domain';

/** Intervalo de refresco automático para datos en vivo (5 min). Un valor bajo puede hacer que Fail2Ban o Imunify360 bloqueen la IP del dashboard. */
const REFRESH_INTERVAL = 5 * 60 * 1000;

export function useForceMockData() {
  return typeof window !== 'undefined' && sessionStorage.getItem('useMockData') === 'true';
}

export function useDomains() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['domains', forceMock],
    queryFn: api.getDomains,
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

export function useConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: api.getConfig,
    staleTime: 5 * 60 * 1000,
  });
}

export function useServerStats() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['server', forceMock],
    queryFn: api.getServer,
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Histórico de CPU, RAM y disco que guarda el backend (no consulta Plesk: lee lo ya muestreado) */
export function useServerHistory(range: MetricsRange) {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['server-history', range, forceMock],
    queryFn: () => api.getServerHistory(range),
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Últimas acciones del Registro de acciones de Plesk (quién cambió qué y desde dónde) */
export function useServerActivity() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['server-activity', forceMock],
    queryFn: api.getServerActivity,
    staleTime: 60 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Ficheros de log configurados en el backend (LOG_FILES) */
export function useLogSources() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['log-sources', forceMock],
    queryFn: api.getLogSources,
    staleTime: 5 * 60 * 1000,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

/** Últimas líneas de un log. Se leen del disco del servidor, no de Plesk: no cuentan para Fail2Ban */
export function useLogTail(id: string | null, lines: number) {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['log-tail', id, lines, forceMock],
    queryFn: () => api.getLogTail(id!, lines),
    staleTime: 30 * 1000,
    refetchInterval: forceMock ? false : REFRESH_INTERVAL,
    enabled: !forceMock && id !== null,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

export function useUser() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['user', forceMock],
    queryFn: api.getUser,
    staleTime: 5 * 60 * 1000,
    enabled: !forceMock,
    retry: (failureCount, error) => failureCount < 2 && !String(error?.message).includes('401'),
  });
}

export function useClients() {
  const forceMock = useForceMockData();
  return useQuery({
    queryKey: ['clients', forceMock],
    queryFn: api.getClients,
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
