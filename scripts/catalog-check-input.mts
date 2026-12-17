import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

export function readJson(root: string, path: string): unknown {
  return JSON.parse(readFileSync(resolve(root, path), 'utf8'));
}

export function readCatalogPages(root: string): (Record<string, unknown> & { slug: string })[] {
  const content = readJson(root, 'web/src/data/site-content.json');
  if (!isRecord(content) || !isArray(content.pages)) {
    throw new Error('Catálogo de páginas inválido.');
  }
  return content.pages.map((page) => {
    if (!isRecord(page) || typeof page.slug !== 'string') {
      throw new Error('Registro de página inválido.');
    }
    return { ...page, slug: page.slug };
  });
}
