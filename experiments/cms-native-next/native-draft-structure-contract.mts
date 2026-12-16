import { validContentLink } from '../cms-content/editorial-routes.mts';

export const DRAFT_STRUCTURE_MAX_BYTES = 8192;
export const DRAFT_REQUEST_MAX_BYTES = 16384;
export const DRAFT_MAX_BLOCKS = 48;
export const DRAFT_MAX_CATEGORIES = 12;
export const draftJsonBytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

export type DraftRun = { text: string; format: 'plain' | 'strong' | 'emphasis' | 'both'; href: string };
export type DraftBlock =
  | { blockType: 'heading'; level: 'h2' | 'h3' | 'h4'; text: string }
  | { blockType: 'paragraph'; runs: DraftRun[] }
  | { blockType: 'list'; style: 'unordered' | 'ordered'; items: { runs: DraftRun[] }[] }
  | { blockType: 'image'; media: number; alt: string; caption: string };
export type DraftStructure = { body: DraftBlock[]; categories: number[] };

export const validReferenceId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';
const exact = (value: unknown, keys: string): value is Record<string, unknown> =>
  object(value) && Object.keys(value).sort().join(',') === keys;
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const text = (value: unknown, max: number, required = true): value is string =>
  typeof value === 'string' &&
  value.length <= max &&
  (!required || value.trim().length > 0) &&
  !/[\u0000-\u001f\u007f]/u.test(value);
const choice = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  allowed.some((candidate) => candidate === value);

function runs(value: unknown): value is DraftRun[] {
  return (
    array(value) &&
    value.length >= 1 &&
    value.length <= 8 &&
    value.every(
      (run) =>
        exact(run, 'format,href,text') &&
        text(run.text, 600) &&
        choice(run.format, ['plain', 'strong', 'emphasis', 'both']) &&
        (run.href === '' || validContentLink(run.href)),
    )
  );
}

function validBlock(block: unknown): block is DraftBlock {
  if (!object(block)) return false;
  switch (block.blockType) {
    case 'heading':
      return exact(block, 'blockType,level,text') && text(block.text, 300) &&
        choice(block.level, ['h2', 'h3', 'h4']);
    case 'paragraph':
      return exact(block, 'blockType,runs') && runs(block.runs);
    case 'list':
      return exact(block, 'blockType,items,style') &&
        choice(block.style, ['unordered', 'ordered']) &&
        array(block.items) && block.items.length >= 1 && block.items.length <= 8 &&
        block.items.every((item) => exact(item, 'runs') && runs(item.runs));
    case 'image':
      return exact(block, 'alt,blockType,caption,media') && validReferenceId(block.media) &&
        text(block.alt, 500) && text(block.caption, 1000, false);
    default:
      return false;
  }
}

// Limites candidatos dimensionados pelas 32 projeções efetivas; autenticação não usa este orçamento.
export function validDraftStructure(value: unknown): value is DraftStructure {
  return (
    exact(value, 'body,categories') &&
    array(value.body) && value.body.length <= DRAFT_MAX_BLOCKS && value.body.every(validBlock) &&
    array(value.categories) && value.categories.length <= DRAFT_MAX_CATEGORIES &&
    value.categories.every(validReferenceId) &&
    new Set(value.categories).size === value.categories.length &&
    draftJsonBytes(value) <= DRAFT_STRUCTURE_MAX_BYTES
  );
}
