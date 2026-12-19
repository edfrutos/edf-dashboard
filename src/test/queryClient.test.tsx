import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createQueryClient } from '@/lib/queryClient';

function Probe({ queryFn }: { queryFn: () => Promise<string> }) {
  const { status, fetchStatus } = useQuery({ queryKey: ['probe'], queryFn, retry: false });
  return <p>{`${status}/${fetchStatus}`}</p>;
}

describe('createQueryClient', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('con el navegador sin conexión la consulta se lanza igual y acaba en error (no queda en pausa)', async () => {
    onlineManager.setOnline(false);
    const queryFn = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <Probe queryFn={queryFn} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('error/idle')).toBeInTheDocument());
    expect(queryFn).toHaveBeenCalledTimes(1);
  });
});
