import type { ContentNode } from '@/data/local-content';

export type PublicationAuthor = {
  name: string;
  lattes?: string;
};

export type PublicationRecord = {
  number: number;
  title: string;
  authors: PublicationAuthor[];
  source: string;
  year: number;
};

function textOf(node: ContentNode): string {
  return node.type === 'text' ? node.text : node.children.map(textOf).join(' ');
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function findBibliographyEntries(nodes: ContentNode[]): ContentNode[] {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    const entries = node.children.filter(
      (child) =>
        child.type === 'element' &&
        child.tag === 'div' &&
        /^\s*\d{1,3}\.\s/.test(textOf(child)),
    );
    if (entries.length >= 10) return entries;

    const nested = findBibliographyEntries(node.children);
    if (nested.length) return nested;
  }
  return [];
}

function findFirstParagraph(node: ContentNode): ContentNode | undefined {
  if (node.type !== 'element') return undefined;
  if (node.tag === 'p') return node;
  for (const child of node.children) {
    const paragraph = findFirstParagraph(child);
    if (paragraph) return paragraph;
  }
  return undefined;
}

function collectAuthorLinks(node: ContentNode, links: Map<string, string>): void {
  if (node.type !== 'element') return;
  const href = node.attrs.href;
  if (
    node.tag === 'a' &&
    href &&
    /^https?:\/\/lattes\.cnpq\.br\/\d+\/?$/.test(href)
  ) {
    links.set(normalize(textOf(node)), href);
  }
  for (const child of node.children) collectAuthorLinks(child, links);
}

function parsePublication(entry: ContentNode): PublicationRecord {
  const label = /^\s*(\d{1,3})\.\s/.exec(textOf(entry));
  if (!label) throw new Error('Numeração bibliográfica ausente.');

  // A última referência não contém <p>; ambas as estruturas precisam ser aceitas.
  const citation = findFirstParagraph(entry) ?? entry;
  const original = normalize(textOf(citation))
    .replace(/^\d{1,3}\.\s*/, '')
    .replace(/\s+Citações:\s*.*$/u, '');

  // As referências possuem separadores bibliográficos entre autores, título e periódico.
  const authorEnd = original.indexOf(' . ');
  const titleEnd = original.indexOf('. ', authorEnd + 3);
  if (authorEnd < 0 || titleEnd < 0) {
    throw new Error(`Formato bibliográfico não reconhecido: ${label[1]}.`);
  }

  const authorsText = original.slice(0, authorEnd);
  const title = original.slice(authorEnd + 3, titleEnd).trim();
  const publicationInfo = original.slice(titleEnd + 2).trim();
  const yearMatch = /,\s*((?:19|20)\d{2})\.?$/.exec(publicationInfo);
  if (!title || !yearMatch) {
    throw new Error(`Título ou ano de publicação não identificado: ${label[1]}.`);
  }

  const links = new Map<string, string>();
  collectAuthorLinks(citation, links);
  const authors = authorsText
    .split(/\s*;\s*/)
    .map(normalize)
    .filter(Boolean)
    .map((name) => ({
      name,
      ...(links.has(name) ? { lattes: links.get(name) } : {}),
    }));

  const source = publicationInfo
    .replace(/,\s*(?:19|20)\d{2}\.?$/, '')
    .replace(/\s+,/g, ',')
    .trim();

  if (!authors.length || !source) {
    throw new Error(`Dados bibliográficos incompletos: ${label[1]}.`);
  }

  return {
    number: Number(label[1]),
    title,
    authors,
    source,
    year: Number(yearMatch[1]),
  };
}

/** Converte os trabalhos já publicados em referências visuais padronizadas, sem inventar dados. */
export function getPublicationRecords(nodes: ContentNode[]): PublicationRecord[] {
  const entries = findBibliographyEntries(nodes);
  return entries.map(parsePublication);
}
