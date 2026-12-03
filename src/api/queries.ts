import { useQuery } from '@tanstack/react-query';
import { api } from './client';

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
