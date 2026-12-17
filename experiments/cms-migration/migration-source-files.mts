import { readFileSync } from 'node:fs';

type Row = Record<string, unknown>;
type MigrationAttributes = Row & {
  href?: string;
  src?: string;
  alt?: string;
  title?: string;
  id?: string;
  width?: number;
  height?: number;
  colSpan?: number;
  rowSpan?: number;
  scope?: string;
  dateTime?: string;
  'data-layout'?: (typeof layouts)[number];
};
export type MigrationNode = Row & (
  | { type: 'text'; text: string }
  | { type: 'element'; tag: string; attrs: MigrationAttributes; children: MigrationNode[] }
);
type FormField = Row & { name: string; type: string; label: string; required: boolean; options: string[] };
type Form = Row & { id: string; kind: 'contact' | 'comments'; fields: FormField[] };
export type CatalogPage = Row & {
  slug: string;
  title: string;
  localPath: string;
  kind: 'page' | 'post';
  date: string;
  modified: string;
  nodes: MigrationNode[];
  forms: Form[];
  categorySlugs: string[];
};
export type MigrationCatalog = Row & { pages: CatalogPage[] };
type Photo = Row & { id: number; caption: string };
type Equipment = Row & { item: number; name: string; photo: number; brand?: string; model?: string; year?: number; notes?: string };
type Software = Row & { name: string; vendor: string; license: string };
type Laboratory = Row & {
  slug: string; code: string; name: string; area: string; description: string;
  installations: string; pages: string; pnipe?: string;
  photos: Photo[]; techniques: string[]; equipment: Equipment[];
};
export type MigrationInfrastructure = Row & {
  source: string;
  labs: Laboratory[];
  common: Equipment[];
  software: Software[];
  hangarPhotos: Photo[];
};
export type MigrationAsset = Row & { filename: string; bytes: number } & (
  | { sha256: string; gitSha?: string }
  | { sha256?: string; gitSha: string }
);

const row = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const items = <T,>(value: unknown, predicate: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.every(predicate);
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const text = (value: unknown): value is string => typeof value === 'string';
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');

const layouts = [
  'row',
  'column',
  'logos',
  'publication',
  'gallery',
  'accordion',
  'tab-panel',
  'tabs',
  'card',
] as const;

function attributes(value: unknown): value is MigrationAttributes {
  return (
    row(value) &&
    ['href', 'src', 'alt', 'title', 'id', 'scope', 'dateTime'].every(
      (key) => !Object.hasOwn(value, key) || text(value[key]),
    ) &&
    ['width', 'height', 'colSpan', 'rowSpan'].every(
      (key) => !Object.hasOwn(value, key) || typeof value[key] === 'number',
    ) &&
    (!Object.hasOwn(value, 'data-layout') || layouts.some((layout) => layout === value['data-layout']))
  );
}

function node(value: unknown): value is MigrationNode {
  if (!row(value)) return false;
  return value.type === 'text'
    ? text(value.text)
    : value.type === 'element' && text(value.tag) && attributes(value.attrs) && items(value.children, node);
}

function formField(value: unknown): value is FormField {
  return row(value) && text(value.name) && text(value.type) && text(value.label) &&
    typeof value.required === 'boolean' && strings(value.options);
}

function form(value: unknown): value is Form {
  return row(value) && text(value.id) && (value.kind === 'contact' || value.kind === 'comments') &&
    items(value.fields, formField);
}

function photo(value: unknown): value is Photo {
  return row(value) && positive(value.id) && text(value.caption);
}

function equipment(value: unknown): value is Equipment {
  return row(value) && positive(value.item) && text(value.name) && positive(value.photo) &&
    ['brand', 'model', 'notes'].every((key) => !Object.hasOwn(value, key) || text(value[key])) &&
    (!Object.hasOwn(value, 'year') || positive(value.year));
}

function software(value: unknown): value is Software {
  return row(value) && text(value.name) && text(value.vendor) && text(value.license);
}

function laboratory(value: unknown): value is Laboratory {
  return row(value) &&
    ['slug', 'code', 'name', 'area', 'description', 'installations', 'pages'].every((key) => text(value[key])) &&
    (!Object.hasOwn(value, 'pnipe') || text(value.pnipe)) && items(value.photos, photo) &&
    strings(value.techniques) && items(value.equipment, equipment);
}

function page(value: unknown): value is CatalogPage {
  return (
    row(value) &&
    typeof value.slug === 'string' &&
    typeof value.title === 'string' &&
    typeof value.localPath === 'string' &&
    (value.kind === 'page' || value.kind === 'post') &&
    typeof value.date === 'string' &&
    typeof value.modified === 'string' &&
    items(value.nodes, node) &&
    items(value.forms, form) &&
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

// Validate source structure without normalizing, filtering or replacing historical values.
// Domain reviewers remain responsible for editorial semantics and media integrity.
export function readMigrationCatalog(root: URL): MigrationCatalog {
  const value = readJson(root, 'web/src/data/site-content.json');
  if (!row(value) || !Array.isArray(value.pages) || !value.pages.every(page))
    throw new Error('Invalid migration catalog envelope');
  return { ...value, pages: value.pages };
}

export function readMigrationInfrastructure(root: URL): MigrationInfrastructure {
  const value = readJson(root, 'web/src/data/report-infrastructure.json');
  if (!row(value) || !text(value.source) || !items(value.labs, laboratory) || !items(value.common, equipment) || !items(value.software, software) || !items(value.hangarPhotos, photo))
    throw new Error('Invalid migration infrastructure envelope');
  return { ...value, source: value.source, labs: value.labs, common: value.common, software: value.software, hangarPhotos: value.hangarPhotos };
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
