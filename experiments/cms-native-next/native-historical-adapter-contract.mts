type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
const incompatible = () => new Error('Modelo histórico incompatível.');

function named(items: unknown, key: 'slug' | 'name', name: string): Row {
  if (!Array.isArray(items)) throw incompatible();
  const matches = items.filter((item: unknown): item is Row => isRow(item) && item[key] === name);
  const match = matches[0];
  if (matches.length !== 1 || !match) throw incompatible();
  return match;
}
function limit(field: Row): number {
  const value = field.maxRows;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw incompatible();
  return value;
}

// Read the historical model, not the narrower editable draft limits.
export function readHistoricalProjectionLimits(definitions: unknown): { blockLimit: number; runLimit: number; itemLimit: number } {
  const entries = named(definitions, 'slug', 'entries');
  const body = named(entries.fields, 'name', 'body');
  const paragraph = named(body.blocks, 'slug', 'paragraph');
  const list = named(body.blocks, 'slug', 'list');
  const runs = named(paragraph.fields, 'name', 'runs');
  const items = named(list.fields, 'name', 'items');
  if (body.type !== 'blocks' || runs.type !== 'array' || items.type !== 'array') throw incompatible();
  return { blockLimit: limit(body), runLimit: limit(runs), itemLimit: limit(items) };
}

export type ImportEvidenceResult =
  | { classification: 'blocked'; reason: string; authorized: false }
  | { classification: 'import-evidence-matched'; reason: null; authorized: false };

// Legacy evidence is diagnostic only; never accept an authorization claim.
export function normalizeImportEvidence(value: unknown): ImportEvidenceResult {
  if (isRow(value) && value.authorized === false) {
    if (value.classification === 'import-evidence-matched' && value.reason === null)
      return { classification: 'import-evidence-matched', reason: null, authorized: false };
    if (value.classification === 'blocked' && typeof value.reason === 'string' && value.reason.length > 0)
      return { classification: 'blocked', reason: value.reason, authorized: false };
  }
  return { classification: 'blocked', reason: 'invalid-reviewed-evidence', authorized: false };
}
