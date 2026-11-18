import type { ContentNode, LocalContentPage } from '@/data/local-content';

type ElementNode = Extract<ContentNode, { type: 'element' }>;

function isElement(node: ContentNode, tag: string): node is ElementNode {
  return node.type === 'element' && node.tag === tag;
}

export type PostArticleContent = {
  image: ElementNode | null;
  body: ContentNode[];
};

/**
 * O snapshot conserva o HTML histórico completo para rastreabilidade.
 * A apresentação editorial usa apenas a foto de abertura e o corpo da notícia;
 * metadados duplicados, navegação WordPress, autoria e comentários não são publicados.
 */
export function extractPostArticle(page: LocalContentPage): PostArticleContent | null {
  if (page.kind !== 'post') return null;

  const article = page.nodes.find(
    (node) => isElement(node, 'article') && node.attrs.id?.startsWith(`${page.slug}--post-`),
  );
  if (!article || article.type !== 'element') return null;

  const sections = article.children.filter((node) => isElement(node, 'div'));
  const header = sections[0];
  const body = sections[1];
  if (!header || !body || header.type !== 'element' || body.type !== 'element') return null;

  const image =
    header.children.find(
      (node) =>
        isElement(node, 'img') &&
        /^\/images\/content\/[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp|gif|avif)$/.test(
          node.attrs.src ?? '',
        ),
    ) ?? null;

  // Um registro de 2019 não possui texto editorial: o segundo bloco é apenas
  // a linha antiga de categoria/autor/data/comentários. Não a tratar como notícia.
  function extractText(node: ContentNode): string {
    return node.type === 'text' ? node.text : node.children.map(extractText).join(' ');
  }
  const isMetadataOnly = /^\s*Categor(?:y|ies):/i.test(extractText(body).trim());

  return {
    image: image?.type === 'element' ? image : null,
    body: isMetadataOnly ? [] : body.children,
  };
}
