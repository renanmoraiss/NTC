import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { editorialPages } from '@/lib/editorial-pages';
import {
  archivePosts,
  isPlaceholder,
  mapOriginalHref,
  NEWS_ARCHIVE_PAGE_SIZE,
  newsArchivePosts,
} from '@/lib/archive';
import { legacyItemExists } from '@/lib/legacy-taxonomies';
import { navigationDestinations } from '@/lib/navigation';

const root = resolve(process.cwd(), '..');
const readJson = (file: string) => JSON.parse(readFileSync(resolve(root, file), 'utf8'));

const newPages = [
  'gestao-da-qualidade',
  'como-solicitar-servicos',
  'modernizacao-2026',
  'acervo-historico',
];
const originalSlugs = [
  'quem-somos',
  'equipamentos',
  'analise-termica',
  'processamento-e-fabricacao',
  'ensaios-mecanicos',
  'ensaios-nao-destrutivos',
  'caracterizacao-de-materiais',
  'projeto-de-p-e-d',
  'publicacoes',
  'projetos',
  'parceiros',
  'cursos',
  'eventos',
  'ultimas-noticias',
];

describe('atualização de conteúdo 2026 e cobertura original', () => {
  it('possui textos revisados para as 14 páginas internas originais', () => {
    expect(Object.keys(editorialPages).sort()).toEqual([...originalSlugs].sort());
    for (const slug of originalSlugs) {
      const item = editorialPages[slug];
      expect(item?.intro.length).toBeGreaterThan(50);
      expect(item?.source.length).toBeGreaterThan(20);
      expect(item?.sections.length).toBeGreaterThan(0);
    }
  });
  it('disponibiliza as quatro páginas novas em rotas próprias', () => {
    for (const slug of newPages) {
      expect(existsSync(resolve(root, `web/src/app/${slug}/page.tsx`)), slug).toBe(true);
    }
    expect(navigationDestinations.some((x) => x.href === '/gestao-da-qualidade/')).toBe(true);
    expect(navigationDestinations.some((x) => x.href === '/como-solicitar-servicos/')).toBe(true);
  });
  it('preserva todas as 24 notícias e diferencia os seis avisos legados de cursos', () => {
    expect(archivePosts()).toHaveLength(24);
    expect(archivePosts().filter(isPlaceholder)).toHaveLength(6);
    expect(archivePosts('eventos')).toHaveLength(4);
    expect(archivePosts('cursos')).toHaveLength(6);
    expect(archivePosts('ultimas-noticias').every((post) => !isPlaceholder(post))).toBe(true);
  });
  it('respeita as duas páginas originais de notícias sem duplicar publicações', () => {
    const posts = newsArchivePosts();
    expect(NEWS_ARCHIVE_PAGE_SIZE).toBe(10);
    expect(posts.map((post) => post.slug)).toEqual([
      'mencao-honrosa-8-congresso-brasileiro-de-carbono-2019',
      'defesa-de-mestrado-realizada-com-sucesso',
      'artigo-publicado',
      'mais-um-artigo-internacional-publicado-pelo-ntc',
      'o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua',
      'pesquisador-do-ntc-desenvolve-poliuretano-a-partir-de-materia-prima-inovadora-e-obtem-titulo-de-mestre-em-engenharia-mecanica',
      'doutorando-do-ntc-apresenta-trabalho-nos-eua',
      'pesquisadora-do-ntc-publica-artigo-em-revista-internacional',
      'novas-instalacaoes-ntc',
      'modernizacao',
      'lorem-05',
      'lorem-03-2',
      'lorem-01-2',
      'lorem-02-2',
      'lorem-04',
    ]);
    expect(posts.slice(0, NEWS_ARCHIVE_PAGE_SIZE)).toHaveLength(10);
    expect(posts.slice(NEWS_ARCHIVE_PAGE_SIZE)).toHaveLength(5);
    expect(new Set(posts.map((post) => post.slug)).size).toBe(15);
    expect(archivePosts()).toHaveLength(24);
  });
  it('reconhece todos os 83 endereços declarados no sitemap e os tipos históricos', () => {
    const site = readJson('docs/inventory/sitemaps.json') as { sitemaps: { urls: string[] }[] };
    const urls = site.sitemaps.flatMap((item) => item.urls);
    expect(urls).toHaveLength(83);
    for (const url of urls) {
      const parts = new URL(url).pathname.split('/').filter(Boolean);
      const kind = parts[0] ?? '';
      const slug = parts[1] ?? '';
      if (!kind) continue;
      if (kind.startsWith('dt_')) {
        expect(legacyItemExists(kind, slug), url).toBe(true);
        expect(existsSync(resolve(root, `web/src/app/${kind}/[slug]/page.tsx`))).toBe(true);
      } else if (kind === 'category') {
        expect(existsSync(resolve(root, 'web/src/app/category/[slug]/page.tsx'))).toBe(true);
      } else if (kind === '880-2') {
        expect(existsSync(resolve(root, 'web/src/app/880-2/page.tsx'))).toBe(true);
      } else {
        const local = readJson('web/src/data/local-content.json') as { pages: { slug: string }[] };
        expect(local.pages.some((p) => p.slug === kind) || kind === 'contato', url).toBe(true);
      }
    }
  });
  it('não envia links históricos conhecidos de volta ao domínio antigo', () => {
    expect(mapOriginalHref('https://www.ntc.eng.br/category/eventos/')).toBe('/category/eventos/');
    expect(mapOriginalHref('https://www.ntc.eng.br/author/ntc-adm/')).toBe('/author/ntc-adm/');
    expect(mapOriginalHref('https://www.ntc.eng.br/2017/03/19/')).toBe('/2017/03/19/');
    expect(mapOriginalHref('https://www.ntc.eng.br/dt_team/gabriel-barban/')).toBe(
      '/dt_team/gabriel-barban/',
    );
  });
});
