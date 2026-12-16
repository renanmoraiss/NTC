// Contrato puro de URLs: nenhuma dependência do Payload, banco ou rede.
export const editorialAliases = Object.freeze({
  '1267': '/cursos/',
  '880-2': '/',
  'em-breve': '/cursos/',
  'em-breve-2': '/cursos/',
  'em-breve-3': '/cursos/',
  'em-breve-4': '/cursos/',
  'em-breve-5': '/cursos/',
});

export const fixedApplicationPaths = Object.freeze([
  '/',
  '/contato/',
  '/busca/',
  '/como-solicitar-servicos/',
  '/gestao-da-qualidade/',
]);

const reserved = new Set([
  ...Object.keys(editorialAliases),
  ...fixedApplicationPaths.filter((path) => path !== '/').map((path) => path.slice(1, -1)),
  'admin',
  'api',
  'author',
  'category',
  'equipe',
  'feed',
  'home',
  'images',
  'laboratorios',
  'search',
  'sitemap',
  'tag',
]);

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validContentSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 160 &&
    value.trim() === value &&
    slugPattern.test(value)
  );
}

export function validEditorialSlug(slug: unknown): slug is string {
  return validContentSlug(slug) && !reserved.has(slug);
}

export function editorialPath(slug: unknown): string {
  if (!validEditorialSlug(slug)) {
    throw new Error('Slug editorial inválido ou reservado.');
  }
  return '/' + slug + '/';
}
