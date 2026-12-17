// Shared structural contract for the infrastructure report; no I/O or CMS dependencies.
type Row = Record<string, unknown>;

export type InfrastructurePhoto<Extra extends object = object> = Extra & {
  id: number;
  caption: string;
};

export type InfrastructureEquipment<Extra extends object = object> = Extra & {
  item: number;
  name: string;
  brand?: string;
  model?: string;
  year?: number;
  photo: number;
  notes?: string;
};

export type InfrastructureSoftware<Extra extends object = object> = Extra & {
  name: string;
  vendor: string;
  license: string;
};

export type InfrastructureLaboratory<Extra extends object = object> = Extra & {
  slug: string;
  code: string;
  name: string;
  area: string;
  description: string;
  installations: string;
  pnipe?: string;
  pages: string;
  photos: InfrastructurePhoto<Extra>[];
  techniques: string[];
  equipment: InfrastructureEquipment<Extra>[];
};

export type InfrastructureReport = Row & {
  source: string;
  labs: InfrastructureLaboratory<Row>[];
  common: InfrastructureEquipment<Row>[];
  software: InfrastructureSoftware<Row>[];
  hangarPhotos: InfrastructurePhoto<Row>[];
};

const row = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const items = <T,>(value: unknown, predicate: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.every(predicate);
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const text = (value: unknown): value is string => typeof value === 'string';

function photo(value: unknown): value is InfrastructurePhoto<Row> {
  return row(value) && positive(value.id) && text(value.caption);
}

function equipment(value: unknown): value is InfrastructureEquipment<Row> {
  return (
    row(value) &&
    positive(value.item) &&
    text(value.name) &&
    positive(value.photo) &&
    ['brand', 'model', 'notes'].every((key) => !Object.hasOwn(value, key) || text(value[key])) &&
    (!Object.hasOwn(value, 'year') || positive(value.year))
  );
}

function software(value: unknown): value is InfrastructureSoftware<Row> {
  return row(value) && text(value.name) && text(value.vendor) && text(value.license);
}

function laboratory(value: unknown): value is InfrastructureLaboratory<Row> {
  return (
    row(value) &&
    ['slug', 'code', 'name', 'area', 'description', 'installations', 'pages'].every((key) =>
      text(value[key]),
    ) &&
    (!Object.hasOwn(value, 'pnipe') || text(value.pnipe)) &&
    items(value.photos, photo) &&
    items(value.techniques, text) &&
    items(value.equipment, equipment)
  );
}

// Structural validation only; historical meaning and media integrity have separate checks.
export function isInfrastructureReport(value: unknown): value is InfrastructureReport {
  return (
    row(value) &&
    text(value.source) &&
    items(value.labs, laboratory) &&
    items(value.common, equipment) &&
    items(value.software, software) &&
    items(value.hangarPhotos, photo)
  );
}
