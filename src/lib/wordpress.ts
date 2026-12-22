import type { VulnRating, WordPressSite, WordPressVulnerableItem } from '@/types/domain';

export const RATING_LABEL: Record<VulnRating, string> = {
  Critical: 'Crítica',
  High: 'Alta',
  Medium: 'Media',
  Low: 'Baja',
  None: 'Ninguna',
};

const RATING_ORDER: Record<VulnRating, number> = { Critical: 4, High: 3, Medium: 2, Low: 1, None: 0 };

export const ratingLabel = (rating: VulnRating | null) => (rating ? RATING_LABEL[rating] : 'Sin puntuación');

/** Fallos que se avisan también por Telegram y correo */
export const isSerious = (rating: VulnRating | null) => rating === 'Critical' || rating === 'High';

/** La peor gravedad de un programa (sus fallos llegan ordenados del peor al más leve) */
export const worstRating = (item: WordPressVulnerableItem): VulnRating | null => item.vulns[0]?.rating ?? null;

export const TYPE_LABEL: Record<WordPressVulnerableItem['type'], string> = { core: 'WordPress', plugin: 'Plugin', theme: 'Tema' };

/** Qué hacer con un programa vulnerable */
export function remediation(item: WordPressVulnerableItem): string {
  if (item.unpatched) return 'Sin versión corregida: desactívalo y bórralo';
  return item.type === 'core' ? `Actualiza WordPress a ${item.fixedIn} o posterior` : `Actualiza a ${item.fixedIn} o posterior`;
}

export interface WordPressSummary {
  sites: number;
  failed: number;
  checked: number;
  vulnerable: number;
  /** Programas por su peor gravedad */
  byRating: Partial<Record<VulnRating | 'unrated', number>>;
}

export function summarize(sites: WordPressSite[]): WordPressSummary {
  const summary: WordPressSummary = { sites: sites.length, failed: 0, checked: 0, vulnerable: 0, byRating: {} };
  for (const site of sites) {
    if (!site.ok) summary.failed++;
    summary.checked += site.checked;
    for (const item of site.items) {
      summary.vulnerable++;
      const key = worstRating(item) ?? 'unrated';
      summary.byRating[key] = (summary.byRating[key] ?? 0) + 1;
    }
  }
  return summary;
}

/** Sitios con algo que contar, primero los que tienen fallos más graves */
export function sortSites(sites: WordPressSite[]): WordPressSite[] {
  const weight = (s: WordPressSite) => Math.max(-1, ...s.items.map((i) => RATING_ORDER[worstRating(i) ?? 'None']));
  return sites.filter((s) => !s.ok || s.items.length > 0).sort((a, b) => weight(b) - weight(a) || a.host.localeCompare(b.host));
}
