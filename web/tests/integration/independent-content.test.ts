import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { localContentPages, type ContentNode } from '@/data/local-content';
import { extractPostArticle } from '@/lib/post-article';

const root = resolve(process.cwd(), '..');
const legacyTerms =
  /(?:ntc\.eng\.br|wp-(?:content|json|admin|includes)|wordpress|related posts|deixe um comentário|cancelar resposta|categories?:)/i;

function* allNodes(nodes: ContentNode[]): Generator<ContentNode> {
  for (const node of nodes) {
    yield node;
    if (node.type === 'element') yield* allNodes(node.children);
  }
}

describe('conteúdo editorial autônomo e mídia de primeira parte', () => {
  it('publica somente as 14 páginas e 18 matérias reais', () => {
    expect(localContentPages).toHaveLength(32);
    expect(localContentPages.filter((page) => page.kind === 'page')).toHaveLength(14);
    expect(localContentPages.filter((page) => page.kind === 'post')).toHaveLength(18);
    expect(new Set(localContentPages.map((page) => page.localPath)).size).toBe(32);
  });

  it('não inclui URLs, autoria técnica ou metadados do CMS antigo no catálogo publicado', () => {
    const source = readFileSync(resolve(root, 'web/src/data/site-content.json'), 'utf8');
    expect(source).not.toMatch(legacyTerms);
    for (const page of localContentPages) {
      expect(page.localPath).toMatch(/^\/(?!\/)/);
      expect(Object.keys(page)).not.toContain('sourceUrl');
      expect(Object.keys(page)).not.toContain('unmappedInternalLinks');
      for (const node of allNodes(page.nodes)) {
        if (node.type !== 'element') continue;
        if (node.attrs.href) expect(node.attrs.href, page.slug).not.toMatch(legacyTerms);
      }
    }
  });

  it('aponta todas as imagens editoriais para arquivos armazenados no próprio repositório', () => {
    let count = 0;
    for (const page of localContentPages) {
      for (const node of allNodes(page.nodes)) {
        if (node.type !== 'element' || !node.attrs.src) continue;
        count += 1;
        expect(node.attrs.src, page.slug).toMatch(/^\/images\//);
        expect(
          existsSync(resolve(root, `web/public${node.attrs.src}`)),
          `${page.slug}: ${node.attrs.src}`,
        ).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(30);
  });

  it('a foto integral do congresso pertence aos assets locais publicados', () => {
    const page = localContentPages.find(
      (item) => item.slug === 'o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua',
    );
    expect(page).toBeDefined();
    expect(extractPostArticle(page!)?.image?.attrs.src).toBe(
      '/images/content/4fbc3779a94f6120d238.png',
    );
  });
});
