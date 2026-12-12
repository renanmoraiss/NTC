import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { localContentPages, type ContentNode } from '@/data/local-content';
import { extractPostArticle, postExcerpt } from '@/lib/post-article';

function readableText(nodes: ContentNode[]): string {
  return nodes
    .map((node) => (node.type === 'text' ? node.text : readableText(node.children)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('apresentação editorial das publicações históricas', () => {
  it('isola conteúdo editorial de todas as 18 notícias históricas', () => {
    const posts = localContentPages.filter((page) => page.kind === 'post');
    expect(posts).toHaveLength(18);

    for (const post of posts) {
      const content = extractPostArticle(post);
      expect(content, post.slug).not.toBeNull();
      expect(content?.image?.attrs.src, post.slug).toMatch(/^\/images\/content\//);
      if (post.slug === 'mencao-honrosa-8-congresso-brasileiro-de-carbono-2019') {
        expect(readableText(content!.body), post.slug).toBe('');
      } else {
        expect(readableText(content!.body).length, post.slug).toBeGreaterThan(50);
      }
      expect(readableText(content!.body), post.slug).not.toMatch(
        /(?:Deixe um comentário|Cancelar resposta|Related Posts|Navegação de post:)/,
      );
    }
  });

  it('substitui exclusivamente a miniatura recortada do congresso pela imagem original', () => {
    const article = localContentPages.find(
      (item) => item.slug === 'o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua',
    );
    expect(article).toBeDefined();
    expect(extractPostArticle(article!)?.image?.attrs.src).toBe(
      '/images/content/4fbc3779a94f6120d238.png',
    );
  });

  it('reserva a proporção real da foto original antes do carregamento', () => {
    const article = localContentPages.find(
      (item) => item.slug === 'o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua',
    );
    const image = extractPostArticle(article!)?.image?.attrs;
    const file = new URL('../../public/images/content/4fbc3779a94f6120d238.png', import.meta.url);
    const png = readFileSync(file);
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect([image?.width, image?.height]).toEqual([png.readUInt32BE(16), png.readUInt32BE(20)]);
  });

  it('gera resumos curtos a partir do acervo sem inventar autoria ou comentários', () => {
    const posts = localContentPages.filter((page) => page.kind === 'post');
    for (const post of posts) {
      const excerpt = postExcerpt(post);
      if (post.slug === 'mencao-honrosa-8-congresso-brasileiro-de-carbono-2019') {
        expect(excerpt, post.slug).toBe('Registro fotográfico do NTC.');
      } else {
        expect(excerpt.length, post.slug).toBeGreaterThan(30);
      }
      expect(excerpt.length, post.slug).toBeLessThanOrEqual(161);
      expect(excerpt, post.slug).not.toMatch(
        /(?:Categories:|Category:|Deixe um comentário|Related Posts|Navegação de post:)/,
      );
    }
    const photoOnly = posts.find(
      (page) => page.slug === 'mencao-honrosa-8-congresso-brasileiro-de-carbono-2019',
    );
    expect(photoOnly).toBeDefined();
    expect(postExcerpt(photoOnly!)).toBe('Registro fotográfico do NTC.');
  });

  it('apresenta corretamente o início do relato do 22º CBECIMAT', () => {
    const article = localContentPages.find(
      (page) => page.slug === 'alunos-participam-do-22-cbecimat',
    );
    expect(article).toBeDefined();
    expect(readableText(extractPostArticle(article!)!.body)).toMatch(
      /^Alunos do NTC apresentam trabalhos no 22° Congresso/,
    );
    expect(postExcerpt(article!)).toMatch(/^Alunos do NTC apresentam trabalhos no 22° Congresso/);
  });

  it('usa Alunos do Ensino Médio no registro de visita técnica', () => {
    const article = localContentPages.find((page) => page.slug === 'lorem-04');
    expect(article).toBeDefined();
    expect(readableText(extractPostArticle(article!)!.body)).toMatch(
      /^Alunos do Ensino Médio fazem uma visita técnica no NTC/,
    );
    expect(postExcerpt(article!)).toMatch(/^Alunos do Ensino Médio fazem uma visita técnica/);
  });

  it('não aplica o extrator a páginas institucionais', () => {
    const page = localContentPages.find((item) => item.kind === 'page');
    expect(page).toBeDefined();
    expect(extractPostArticle(page!)).toBeNull();
  });
});
