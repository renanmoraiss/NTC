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

  // A fonte legada usava uma miniatura 682x341 que já vinha recortada.
  // O arquivo original está preservado localmente e mantém todo o enquadramento.
  const fullImage =
    page.slug === 'o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua' &&
    image?.type === 'element' &&
    image.attrs.src === '/images/content/72e3a85fa0ca278e3f82.png'
      ? {
          ...image,
          attrs: {
            ...image.attrs,
            src: '/images/content/4fbc3779a94f6120d238.png',
          },
        }
      : image;

  return {
    image: fullImage?.type === 'element' ? fullImage : null,
    body: isMetadataOnly ? [] : body.children,
  };
}

/** Resumo extraído do texto original, sem inferir fatos ou incluir metadados do WordPress. */
export function postExcerpt(page: LocalContentPage, maxLength = 160): string {
  const article = extractPostArticle(page);
  if (!article?.body.length) return 'Registro fotográfico preservado no acervo histórico do NTC.';

  function text(node: ContentNode): string {
    return node.type === 'text' ? node.text : node.children.map(text).join(' ');
  }
  const content = article.body.map(text).join(' ').replace(/\s+/g, ' ').trim();
  if (content.length <= maxLength) return content;
  const prefix = content.slice(0, maxLength + 1);
  const cut = prefix.lastIndexOf(' ');
  return `${prefix.slice(0, cut > maxLength * 0.65 ? cut : maxLength).trimEnd()}…`;
}
