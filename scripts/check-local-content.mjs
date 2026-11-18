// Confere integridade do catálogo autônomo e mídias entregues pelo próprio site.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const data = JSON.parse(read('web/src/data/site-content.json'));
const errors = [];
let images = 0;
const uniqueImages = new Set();
let internalLinks = 0;
function walk(nodes, slug) {
  for (const node of nodes ?? []) {
    if (node.type !== 'element') continue;
    const src = node.attrs?.src;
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
    const href = node.attrs?.href;
    if (href) {
      if (href.startsWith('/')) internalLinks++;
      if (/\/\/(?:www\.)?ntc\.eng\.br|(?:^|\/)wp-(?:content|json|includes|admin)/i.test(href)) {
        errors.push(`Referência externa não permitida: ${slug}: ${href}`);
      }
    }
    walk(node.children, slug);
  }
}
if (data.pages.filter((page) => page.kind === 'page').length !== 14)
  errors.push('Páginas institucionais incompletas.');
if (data.pages.filter((page) => page.kind === 'post').length !== 18)
  errors.push('Matérias incompletas.');
for (const page of data.pages ?? []) {
  if (!/^\/(?!\/)/.test(page.localPath)) errors.push('Caminho não local: ' + page.slug);
  walk(page.nodes, page.slug);
}
for (const file of ['web/src/lib/technical-visuals.ts', 'web/src/lib/records.ts']) {
  for (const match of read(file).matchAll(/(?:src|image):\s*'([^']+)'/g)) {
    if (!match[1].startsWith('/images/') || !existsSync(resolve(root, `web/public${match[1]}`))) {
      errors.push('Mídia institucional ausente: ' + match[1]);
    }
  }
}
if (images !== 107) errors.push('Quantidade de referências a imagens inesperada: ' + images);
console.log(
  `Integridade local: ${data.pages.length} conteúdos, ${images} imagens (${uniqueImages.size} únicas), ${internalLinks} links internos, ${errors.length} erros.`,
);
for (const error of errors) console.error(error);
if (errors.length) process.exitCode = 1;
