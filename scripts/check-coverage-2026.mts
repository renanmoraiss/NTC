// Os caminhos são parte da aplicação e não dependem de sitemaps externos.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isArray, isRecord, readCatalogPages, readJson } from './catalog-check-input.mts';

const removed = new Set(['1267', 'em-breve', 'em-breve-2', 'em-breve-3', 'em-breve-4', 'em-breve-5']);

export function checkLocalCoverage(root: string) {
  const paths = readJson(root, 'web/tests/fixtures/route-paths.json');
  const pages = readCatalogPages(root);
  const taxonomy = readJson(root, 'web/src/data/legacy-taxonomies.json');
  if (!isArray(paths) || !isRecord(taxonomy)) throw new Error('Catálogo de rotas inválido.');
  const slugs = new Set(pages.map((page) => page.slug));
  const errors: string[] = [];
  if (paths.length !== 82 || new Set(paths).size !== paths.length)
    errors.push('Lista de caminhos incompleta ou duplicada.');
  if (pages.length !== 32) errors.push('Catálogo de páginas incompleto.');
  for (const path of paths) {
    if (typeof path !== 'string' || !/^\/(?!\/)/.test(path)) {
      errors.push('Caminho inválido: ' + String(path));
      continue;
    }
    const [kind, slug] = path.split('/').filter(Boolean);
    if (!kind || removed.has(kind)) continue;
    if (Object.hasOwn(taxonomy, kind)) {
      const entries = taxonomy[kind];
      if (
        !isArray(entries) ||
        !entries.includes(slug) ||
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
  return { paths: paths.length, pages: pages.length, errors };
}

export function runLocalCoverage(): void {
  const { paths, pages, errors } = checkLocalCoverage(resolve(import.meta.dirname, '..'));
  console.log(`Cobertura local: ${paths} caminhos, ${pages} páginas/matérias, ${errors.length} erros.`);
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}
