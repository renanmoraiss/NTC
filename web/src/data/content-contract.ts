// Shared structural contract for the local editorial catalog; no I/O or CMS dependencies.
type Row = Record<string, unknown>;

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

export type ContentAttributes<Extra extends object = object> = Extra & {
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

export type ContentNode<Extra extends object = object> = Extra &
  (
    | { type: 'text'; text: string }
    | { type: 'element'; tag: string; attrs: ContentAttributes<Extra>; children: ContentNode<Extra>[] }
  );

type FormField<Extra extends object> = Extra & {
  name: string;
  type: string;
  label: string;
  required: boolean;
  options: string[];
};
type Form<Extra extends object> = Extra & {
  id: string;
  kind: 'contact' | 'comments';
  fields: FormField<Extra>[];
};

export type LocalContentPage<Extra extends object = object> = Extra & {
  slug: string;
  title: string;
  localPath: string;
  kind: 'page' | 'post';
  date: string;
  modified: string;
  nodes: ContentNode<Extra>[];
  forms: Form<Extra>[];
  categorySlugs: string[];
};

export type ContentCatalog = Row & { pages: LocalContentPage<Row>[] };

const row = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const items = <T,>(value: unknown, predicate: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.every(predicate);
const text = (value: unknown): value is string => typeof value === 'string';
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');

function attributes(value: unknown): value is ContentAttributes<Row> {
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

function node(value: unknown): value is ContentNode<Row> {
  if (!row(value)) return false;
  return value.type === 'text'
    ? text(value.text)
    : value.type === 'element' &&
        text(value.tag) &&
        attributes(value.attrs) &&
        items(value.children, node);
}

function formField(value: unknown): value is FormField<Row> {
  return (
    row(value) &&
    text(value.name) &&
    text(value.type) &&
    text(value.label) &&
    typeof value.required === 'boolean' &&
    strings(value.options)
  );
}

function form(value: unknown): value is Form<Row> {
  return (
    row(value) &&
    text(value.id) &&
    (value.kind === 'contact' || value.kind === 'comments') &&
    items(value.fields, formField)
  );
}

function page(value: unknown): value is LocalContentPage<Row> {
  return (
    row(value) &&
    text(value.slug) &&
    text(value.title) &&
    text(value.localPath) &&
    (value.kind === 'page' || value.kind === 'post') &&
    text(value.date) &&
    text(value.modified) &&
    items(value.nodes, node) &&
    items(value.forms, form) &&
    strings(value.categorySlugs)
  );
}

// Structural validation only; editorial safety and media integrity have separate checks.
export function isContentCatalog(value: unknown): value is ContentCatalog {
  return row(value) && items(value.pages, page);
}
