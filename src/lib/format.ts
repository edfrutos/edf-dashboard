/** Formatea un tráfico en GB (sin redondear en origen) para mostrarlo. */
export function formatGb(gb: number, decimals = 2): string {
  if (!Number.isFinite(gb) || gb <= 0) return '0 GB';
  const min = 1 / 10 ** decimals;
  if (gb < min) return `< ${min.toFixed(decimals)} GB`;
  return `${gb.toFixed(decimals)} GB`;
}

/** Formatea MB (como los envía el backend: bytes / 1024²) en GB binarios, igual que las métricas del servidor. */
export function formatMbAsGb(mb: number, decimals = 1): string {
  if (!Number.isFinite(mb) || mb < 0) return '0 GB';
  return `${(mb / 1024).toFixed(decimals)} GB`;
}
