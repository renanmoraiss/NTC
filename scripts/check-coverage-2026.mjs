// Os caminhos são parte da aplicação e não dependem de sitemaps externos.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const paths = JSON.parse(
  readFileSync(resolve(root, 'web/tests/fixtures/route-paths.json'), 'utf8'),
);
const content = JSON.parse(readFileSync(resolve(root, 'web/src/data/site-content.json'), 'utf8'));
const taxonomy = JSON.parse(
  readFileSync(resolve(root, 'web/src/data/legacy-taxonomies.json'), 'utf8'),
);
const slugs = new Set(content.pages.map((page) => page.slug));
const removed = new Set([
  '1267',
  'em-breve',
  'em-breve-2',
  'em-breve-3',
  'em-breve-4',
  'em-breve-5',
]);
const errors = [];

if (paths.length !== 82 || new Set(paths).size !== paths.length)
  errors.push('Lista de caminhos incompleta ou duplicada.');
if (content.pages.length !== 32) errors.push('Catálogo de páginas incompleto.');
for (const path of paths) {
  if (typeof path !== 'string' || !/^\/(?!\/)/.test(path)) {
    errors.push('Caminho inválido: ' + String(path));
    continue;
  }
  const [kind, slug] = path.split('/').filter(Boolean);
  if (!kind || removed.has(kind)) continue;
  if (Object.hasOwn(taxonomy, kind)) {
    if (
      !taxonomy[kind].includes(slug) ||
      !existsSync(resolve(root, `web/src/app/${kind}/[slug]/page.tsx`))
    )
      errors.push('Rota de diretório ausente: ' + path);
    continue;
  }
  if (kind === 'category' || kind === 'author') {
    if (!existsSync(resolve(root, `web/src/app/${kind}/[slug]/page.tsx`)))
      errors.push('Rota de arquivo ausente: ' + path);
    continue;
  }
  if (kind === '880-2' || kind === 'contato') {
    if (!existsSync(resolve(root, `web/src/app/${kind}/page.tsx`)))
      errors.push('Rota institucional ausente: ' + path);
    continue;
  }
  if (slugs.has(kind) && existsSync(resolve(root, 'web/src/app/[slug]/page.tsx'))) continue;
  errors.push('Caminho sem rota da aplicação: ' + path);
}
console.log(
  `Cobertura local: ${paths.length} caminhos, ${content.pages.length} páginas/matérias, ${errors.length} erros.`,
);
for (const error of errors) console.error(error);
if (errors.length) process.exitCode = 1;
