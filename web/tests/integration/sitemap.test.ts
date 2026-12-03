import { describe, expect, it } from 'vitest';
import { canonicalUrl, isPrivatePath } from '@/lib/publication-policy';
import { sitemapPaths } from '@/lib/sitemap-paths';

describe('inventário do sitemap', () => {
  it('inclui páginas atuais sem rotas privadas, aliases antigos ou duplicidades', () => {
    const paths = sitemapPaths();
    expect(paths).toContain('/');
    expect(paths).toContain('/publicacoes/');
    expect(paths).toContain('/contato/');
    expect(paths.some((path) => path.startsWith('/laboratorios/'))).toBe(true);
    expect(paths.some((path) => path.startsWith('/equipe/'))).toBe(true);
    expect(paths).not.toContain('/880-2/');
    expect(paths).not.toContain('/em-breve/');
    expect(paths.every((path) => !isPrivatePath(path))).toBe(true);
    const urls = paths.map((path) => canonicalUrl(path, 'https://ntc.eng.br'));
    expect(urls.every(Boolean)).toBe(true);
    expect(new Set(urls).size).toBe(paths.length);
  });
});
