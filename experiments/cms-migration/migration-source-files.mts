import { readFileSync } from 'node:fs';

type Row = Record<string, unknown>;
export type CatalogPage = Row & {
  slug: string;
  title: string;
  localPath: string;
  kind: 'page' | 'post';
  date: string;
  modified: string;
  nodes: Row[];
  forms: Row[];
  categorySlugs: string[];
};
export type MigrationCatalog = Row & { pages: CatalogPage[] };
export type MigrationInfrastructure = Row & {
  labs: Row[];
  common: Row[];
  software: Row[];
  hangarPhotos: Row[];
};
export type MigrationAsset = Row & { filename: string; bytes: number } & (
  | { sha256: string; gitSha?: string }
  | { sha256?: string; gitSha: string }
);

const row = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const rows = (value: unknown): value is Row[] => Array.isArray(value) && value.every(row);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');

function page(value: unknown): value is CatalogPage {
  return (
    row(value) &&
    typeof value.slug === 'string' &&
    typeof value.title === 'string' &&
    typeof value.localPath === 'string' &&
    (value.kind === 'page' || value.kind === 'post') &&
    typeof value.date === 'string' &&
    typeof value.modified === 'string' &&
    rows(value.nodes) &&
    rows(value.forms) &&
    strings(value.categorySlugs)
  );
}

function asset(value: unknown): value is MigrationAsset {
  if (!row(value)) return false;
  const validSha = typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.sha256);
  const validGit = typeof value.gitSha === 'string' && /^[a-f0-9]{40}$/.test(value.gitSha);
  return (
    typeof value.filename === 'string' &&
    value.filename.length > 0 &&
    (validSha || validGit) &&
    (!Object.hasOwn(value, 'sha256') || validSha) &&
    (!Object.hasOwn(value, 'gitSha') || validGit) &&
    typeof value.bytes === 'number' &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes > 0
  );
}

function readJson(root: URL, path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, root), 'utf8'));
}

// Validate the file envelope without normalizing, filtering or replacing historical values.
// Domain reviewers remain responsible for nested editorial semantics and media integrity.
export function readMigrationCatalog(root: URL): MigrationCatalog {
  const value = readJson(root, 'web/src/data/site-content.json');
  if (!row(value) || !Array.isArray(value.pages) || !value.pages.every(page))
    throw new Error('Invalid migration catalog envelope');
  return { ...value, pages: value.pages };
}

export function readMigrationInfrastructure(root: URL): MigrationInfrastructure {
  const value = readJson(root, 'web/src/data/report-infrastructure.json');
  if (!row(value) || !rows(value.labs) || !rows(value.common) || !rows(value.software) || !rows(value.hangarPhotos))
    throw new Error('Invalid migration infrastructure envelope');
  return { ...value, labs: value.labs, common: value.common, software: value.software, hangarPhotos: value.hangarPhotos };
}

export function readMigrationManifest(root: URL): MigrationAsset[] {
  const value = readJson(root, 'web/tests/fixtures/asset-manifest.json');
  if (!Array.isArray(value) || !value.every(asset))
    throw new Error('Invalid migration asset manifest envelope');
  return value;
}

export function readMigrationComponents(root: URL, names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('Invalid migration component name');
    return [name, readFileSync(new URL('web/src/components/' + name + '.tsx', root), 'utf8')];
  }));
}
