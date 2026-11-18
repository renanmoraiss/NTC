import { describe, expect, it } from 'vitest';
import { localContentPages, type ContentNode } from '@/data/local-content';
import { extractPostArticle } from '@/lib/post-article';

function readableText(nodes: ContentNode[]): string {
  return nodes
    .map((node) => (node.type === 'text' ? node.text : readableText(node.children)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('apresentação editorial das publicações históricas', () => {
  it(
    'identifica imagem e conteúdo real em todas as 18 publicações sem expor metadados legados',
    () => {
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
    },
  );

  it('não aplica o extrator a páginas institucionais', () => {
    const page = localContentPages.find((item) => item.kind === 'page');
    expect(page).toBeDefined();
    expect(extractPostArticle(page!)).toBeNull();
  });
});
