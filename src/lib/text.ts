/** Normaliza para buscar sin distinguir mayúsculas ni tildes */
export function normalizeSearch(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}
