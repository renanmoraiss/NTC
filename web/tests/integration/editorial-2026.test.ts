import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { editorialPages } from '@/lib/editorial-pages';
import { archivePosts, NEWS_ARCHIVE_PAGE_SIZE, newsArchivePosts } from '@/lib/archive';
import { localContentPages } from '@/data/local-content';
import { legacyItemExists } from '@/lib/legacy-taxonomies';
import { navigationDestinations } from '@/lib/navigation';

const root = resolve(process.cwd(), '..');
const readJson = (file: string) => JSON.parse(readFileSync(resolve(root, file), 'utf8'));

const newPages = ['gestao-da-qualidade', 'como-solicitar-servicos'];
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
      expect(item?.sections.length).toBeGreaterThan(0);
    }
  });
  it('disponibiliza as duas páginas complementares em rotas próprias', () => {
    for (const slug of newPages) {
      expect(existsSync(resolve(root, `web/src/app/${slug}/page.tsx`)), slug).toBe(true);
    }
    expect(navigationDestinations.some((x) => x.href === '/gestao-da-qualidade/')).toBe(true);
    expect(navigationDestinations.some((x) => x.href === '/como-solicitar-servicos/')).toBe(true);
  });
  it('não mantém arquivos de rota das páginas removidas', () => {
    for (const slug of ['acervo-historico', 'modernizacao-2026']) {
      expect(existsSync(resolve(root, `web/src/app/${slug}/page.tsx`))).toBe(false);
    }
  });

  it('preserva as 18 publicações com conteúdo e exclui os seis anúncios vazios', () => {
    expect(archivePosts()).toHaveLength(18);
    expect(archivePosts('eventos')).toHaveLength(4);
    expect(archivePosts('cursos')).toHaveLength(0);
    expect(archivePosts().some((post) => post.title === 'Em breve!')).toBe(false);
  });
  it('preserva a paginação antiga sem misturar eventos às notícias', () => {
    const posts = newsArchivePosts();
    expect(NEWS_ARCHIVE_PAGE_SIZE).toBe(10);
    expect(posts.map((post) => post.slug)).toEqual([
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
    expect(posts.slice(NEWS_ARCHIVE_PAGE_SIZE)).toHaveLength(4);
    expect(new Set(posts.map((post) => post.slug)).size).toBe(14);
    expect(posts.every((post) => !post.categorySlugs.includes('eventos'))).toBe(true);
    expect(archivePosts()).toHaveLength(18);
  });
  it('reconhece os 82 caminhos declarados pela própria aplicação', () => {
    const paths = readJson('web/tests/fixtures/route-paths.json') as string[];
    expect(paths).toHaveLength(82);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path).toMatch(/^\/(?!\/)/);
      const parts = path.split('/').filter(Boolean);
      const kind = parts[0] ?? '';
      const slug = parts[1] ?? '';
      if (!kind) continue;
      if (kind.startsWith('dt_')) {
        expect(legacyItemExists(kind, slug), path).toBe(true);
        expect(existsSync(resolve(root, `web/src/app/${kind}/[slug]/page.tsx`))).toBe(true);
      } else if (kind === 'category') {
        expect(existsSync(resolve(root, 'web/src/app/category/[slug]/page.tsx'))).toBe(true);
      } else if (kind === '880-2') {
        expect(existsSync(resolve(root, 'web/src/app/880-2/page.tsx'))).toBe(true);
      } else {
        expect(
          localContentPages.some((page) => page.slug === kind) ||
            kind === 'contato' ||
            ['1267', 'em-breve', 'em-breve-2', 'em-breve-3', 'em-breve-4', 'em-breve-5'].includes(
              kind,
            ),
          path,
        ).toBe(true);
      }
    }
  });
  it('não depende de URLs de outra origem para navegação e conteúdo', () => {
    for (const page of localContentPages) {
      expect(page.localPath).toMatch(/^\/(?!\/)/);
      expect(page.localPath).not.toMatch(/^\/\//);
    }
  });
});
