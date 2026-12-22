import { describe, expect, it } from 'vitest';
import { ratingLabel, remediation, sortSites, summarize } from '@/lib/wordpress';
import type { WordPressSite, WordPressVulnerableItem } from '@/types/domain';

const item = (over: Partial<WordPressVulnerableItem> = {}): WordPressVulnerableItem => ({
  type: 'plugin',
  slug: 'x',
  name: 'X',
  version: '1.0',
  status: 'active',
  fixedIn: '1.1',
  unpatched: false,
  vulns: [{ id: '1', title: 'Fallo', rating: 'High', score: 7.5, cve: null, link: null, published: null }],
  ...over,
});

const site = (over: Partial<WordPressSite> = {}): WordPressSite => ({
  id: 1,
  url: 'https://a.es',
  host: 'a.es',
  name: 'A',
  version: '7.2',
  ok: true,
  checked: 10,
  items: [],
  ...over,
});

describe('lib/wordpress', () => {
  it('nombra gravedades y qué hacer', () => {
    expect(ratingLabel('Critical')).toBe('Crítica');
    expect(ratingLabel(null)).toBe('Sin puntuación');
    expect(remediation(item())).toBe('Actualiza a 1.1 o posterior');
    expect(remediation(item({ type: 'core', fixedIn: '7.2.1' }))).toBe('Actualiza WordPress a 7.2.1 o posterior');
    expect(remediation(item({ unpatched: true, fixedIn: null }))).toBe('Sin versión corregida: desactívalo y bórralo');
  });

  it('resume y ordena: primero lo más grave, sin las webs limpias', () => {
    const critical = item({ vulns: [{ id: '2', title: 'RCE', rating: 'Critical', score: 9.8, cve: null, link: null, published: null }] });
    const sites = [
      site({ id: 1, host: 'b.es', items: [item()] }),
      site({ id: 2, host: 'limpia.es' }),
      site({ id: 3, host: 'c.es', items: [critical, item({ vulns: [{ id: '3', title: 'S', rating: null, score: null, cve: null, link: null, published: null }] })] }),
      site({ id: 4, host: 'rota.es', ok: false, error: 'x', checked: 0 }),
    ];
    expect(summarize(sites)).toEqual({ sites: 4, failed: 1, checked: 30, vulnerable: 3, byRating: { High: 1, Critical: 1, unrated: 1 } });
    expect(sortSites(sites).map((s) => s.host)).toEqual(['c.es', 'b.es', 'rota.es']);
  });
});
