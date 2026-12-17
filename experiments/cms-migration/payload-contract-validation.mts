import { canonical, isPlainObject as plain } from './canonical-fingerprint.mts';

type Row = Record<string, unknown>;
export type ContractField = {
  name: string;
  type: string;
  required?: boolean;
  min?: number;
  max?: number;
  minRows?: number;
  maxRows?: number;
  maxLength?: number;
  relationTo?: string;
  hasMany?: boolean;
  options?: readonly unknown[];
  fields?: readonly ContractField[];
  blocks?: readonly { slug: string; fields: readonly ContractField[] }[];
  validate?: (value: unknown) => unknown;
};
type Issue = { path: string; code: string };
type BodySource = { source: string; data: unknown; mediaRef?: unknown };
type Relation = { field: 'media'; collection: 'media'; key: string };
type BodyCandidate = { index: number; source: string; fields: Row; relations: Relation[] };

export function describeField(field: ContractField): Row {
  const result: Row = { name: field.name, type: field.type, required: !!field.required };
  for (const name of [
    'min',
    'max',
    'minRows',
    'maxRows',
    'maxLength',
    'relationTo',
    'hasMany',
  ] as const) {
    if (field[name] !== undefined) result[name] = field[name];
  }
  if (field.options) result.options = [...field.options];
  if (field.fields) result.fields = field.fields.map(describeField);
  if (field.blocks)
    result.blocks = field.blocks.map((block) => ({
      slug: block.slug,
      fields: block.fields.map(describeField),
    }));
  return result;
}

export function validScalar(field: ContractField, value: unknown): boolean {
  if (field.type === 'text' || field.type === 'textarea') {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      (field.maxLength !== undefined && value.length > field.maxLength)
    )
      return false;
  } else if (field.type === 'select') {
    if (!field.options?.includes(value)) return false;
  } else if (field.type === 'number') {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      (field.min !== undefined && value < field.min) ||
      (field.max !== undefined && value > field.max)
    )
      return false;
  } else return false;
  return !field.validate || field.validate(value) === true;
}

function validateNested(
  fields: readonly ContractField[],
  value: unknown,
  path: string,
  issues: Issue[],
  skip: readonly string[] = [],
): void {
  if (!plain(value)) {
    issues.push({ path, code: 'invalid-object' });
    return;
  }
  const byName = new Map(fields.map((field) => [field.name, field]));
  for (const [name, item] of Object.entries(value)) {
    if (skip.includes(name)) continue;
    const field = byName.get(name);
    const location = path + '/' + name;
    if (!field) issues.push({ path: location, code: 'unknown-field' });
    else if (field.type === 'array') {
      if (
        !field.fields ||
        !Array.isArray(item) ||
        item.length < (field.minRows ?? 0) ||
        item.length > (field.maxRows ?? Infinity)
      ) {
        issues.push({ path: location, code: 'invalid-array' });
      } else {
        const nested = field.fields;
        item.forEach((row: unknown, i: number) =>
          validateNested(nested, row, location + '/' + i, issues),
        );
      }
    } else if (!validScalar(field, item)) issues.push({ path: location, code: 'invalid-value' });
  }
  for (const field of fields) {
    if (field.required && !skip.includes(field.name) && !Object.hasOwn(value, field.name))
      issues.push({ path: path + '/' + field.name, code: 'required-field-missing' });
  }
}

export function reviewBody(
  field: ContractField | undefined,
  blocks: readonly BodySource[],
  mediaKeys: ReadonlySet<string>,
) {
  const issues: Issue[] = [];
  const candidates: BodyCandidate[] = [];
  if (!field || field.type !== 'blocks' || !field.blocks || !Array.isArray(blocks))
    throw new Error('Invalid body contract');
  if (blocks.length > (field.maxRows ?? Infinity))
    issues.push({ path: 'body', code: 'block-limit' });
  const definitions = field.blocks;
  blocks.forEach((block: BodySource, index: number) => {
    const path = 'body/' + index;
    const value = block.data;
    const definition = plain(value)
      ? definitions.find((item) => item.slug === value.blockType)
      : undefined;
    if (!definition || !plain(value)) {
      issues.push({ path, code: 'unknown-block' });
      return;
    }
    const start = issues.length;
    const relations: Relation[] = [];
    if (value.blockType === 'image') {
      const target = typeof block.mediaRef === 'string' ? 'web/public' + block.mediaRef : null;
      if (target === null || !mediaKeys.has(target)) issues.push({ path, code: 'unresolved-body-media' });
      else relations.push({ field: 'media', collection: 'media', key: target });
      if (Object.hasOwn(value, 'media')) issues.push({ path, code: 'unexpected-media-id' });
    } else if (block.mediaRef) issues.push({ path, code: 'unexpected-media-reference' });
    validateNested(
      definition.fields,
      value,
      path,
      issues,
      value.blockType === 'image' ? ['blockType', 'media'] : ['blockType'],
    );
    if (issues.length === start) {
      const fields = canonical(value);
      if (!plain(fields)) throw new Error('Invalid normalized body fields');
      candidates.push({ index, source: block.source, fields, relations });
    }
  });
  return { candidates, issues };
}

