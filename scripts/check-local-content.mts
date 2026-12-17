// Confere integridade do catálogo autônomo e mídias entregues pelo próprio site.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isArray, isRecord, readCatalogPages } from './catalog-check-input.mts';

export function checkLocalContent(root: string) {
  const pages = readCatalogPages(root);
  const errors: string[] = [];
  let images = 0;
  const uniqueImages = new Set<string>();
  let internalLinks = 0;
  function walk(nodes: unknown, slug: string): void {
    if (nodes === null || nodes === undefined) return;
    if (!isArray(nodes)) throw new Error('Nós de conteúdo inválidos: ' + slug);
    for (const node of nodes) {
      if (!isRecord(node)) throw new Error('Nó de conteúdo inválido: ' + slug);
      if (node.type !== 'element') continue;
      const attrs = node.attrs;
      if (attrs != null && !isRecord(attrs)) throw new Error('Atributos inválidos: ' + slug);
      const src = attrs?.src;
      if (src != null && typeof src !== 'string') throw new Error('Imagem inválida: ' + slug);
      if (src) {
        images++;
        uniqueImages.add(src);
        if (
          !/^\/images\/[a-zA-Z0-9._/-]+\.(?:png|jpe?g|gif|webp|avif)$/.test(src) ||
          src.includes('..') ||
          !existsSync(resolve(root, `web/public${src}`))
        ) {
          errors.push(`Imagem não local ou inexistente: ${slug}: ${src}`);
        }
      }
      const href = attrs?.href;
      if (href != null && typeof href !== 'string') throw new Error('Link inválido: ' + slug);
      if (href) {
        if (href.startsWith('/')) internalLinks++;
        if (/\/\/(?:www\.)?ntc\.eng\.br|(?:^|\/)wp-(?:content|json|includes|admin)/i.test(href)) {
          errors.push(`Referência externa não permitida: ${slug}: ${href}`);
        }
      }
      walk(node.children, slug);
    }
  }
  if (pages.filter((page) => page.kind === 'page').length !== 14)
    errors.push('Páginas institucionais incompletas.');
  if (pages.filter((page) => page.kind === 'post').length !== 18)
    errors.push('Matérias incompletas.');
  for (const page of pages) {
    if (typeof page.localPath !== 'string' || !/^\/(?!\/)/.test(page.localPath))
      errors.push('Caminho não local: ' + page.slug);
    walk(page.nodes, page.slug);
  }
  for (const file of ['web/src/lib/technical-visuals.ts', 'web/src/lib/records.ts']) {
    const source = readFileSync(resolve(root, file), 'utf8');
    for (const match of source.matchAll(/(?:src|image):\s*'([^']+)'/g)) {
      const src = match[1];
      if (!src || !src.startsWith('/images/') || !existsSync(resolve(root, `web/public${src}`))) {
        errors.push('Mídia institucional ausente: ' + src);
      }
    }
  }
  if (images !== 107) errors.push('Quantidade de referências a imagens inesperada: ' + images);
  return { pages: pages.length, images, uniqueImages: uniqueImages.size, internalLinks, errors };
}

export function runLocalContent(): void {
  const { pages, images, uniqueImages, internalLinks, errors } = checkLocalContent(
    resolve(import.meta.dirname, '..'),
  );
  console.log(
    `Integridade local: ${pages} conteúdos, ${images} imagens (${uniqueImages} únicas), ${internalLinks} links internos, ${errors.length} erros.`,
  );
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}
