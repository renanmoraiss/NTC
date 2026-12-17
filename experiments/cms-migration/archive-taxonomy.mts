const expectedKeys = ['compositos', 'cursos', 'eventos', 'ultimas-noticias'] as const;
export type ArchiveCategory = (typeof expectedKeys)[number];
export type ArchiveCategoryTitles = Record<ArchiveCategory, string>;

function isCategory(value: string): value is ArchiveCategory {
  return expectedKeys.some((key) => key === value);
}

// Read the historical literal, without executing application modules or resolving web aliases.
// This is deliberately not a general TypeScript parser. A changed literal requires review.
export function readArchiveCategoryTitles(source: unknown): ArchiveCategoryTitles {
  if (typeof source !== 'string') throw new Error('Taxonomia editorial não reconhecida.');
  const declarations = [...source.matchAll(/^export const archiveCategories = \{([\s\S]*?)^\} as const;\r?$/gm)];
  const body = declarations[0]?.[1];
  if (declarations.length !== 1 || body === undefined)
    throw new Error('Taxonomia editorial não reconhecida.');
  const titles: Partial<ArchiveCategoryTitles> = {};
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = /^  (?:'([^']+)'|([a-z]+)): '([^']+)',\s*$/.exec(line);
    const key = match?.[1] ?? match?.[2];
    const title = match?.[3];
    if (!key || !isCategory(key) || Object.hasOwn(titles, key) || !title?.trim())
      throw new Error('Taxonomia editorial alterada; revisar contrato.');
    titles[key] = title;
  }
  if (!hasAllCategories(titles)) throw new Error('Taxonomia editorial alterada; revisar contrato.');
  return titles;
}

function hasAllCategories(titles: Partial<ArchiveCategoryTitles>): titles is ArchiveCategoryTitles {
  return expectedKeys.every((key) => Object.hasOwn(titles, key) && typeof titles[key] === 'string');
}
