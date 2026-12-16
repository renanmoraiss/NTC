import { validContentLink } from './content-model.mjs';

export const DRAFT_STRUCTURE_MAX_BYTES = 8192;
export const DRAFT_REQUEST_MAX_BYTES = 16384;
export const DRAFT_MAX_BLOCKS = 48;
export const DRAFT_MAX_CATEGORIES = 12;
export const draftJsonBytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;

export const validReferenceId = (id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const exact = (value, keys) =>
  !!value && typeof value === 'object' && Object.keys(value).sort().join(',') === keys;
const text = (value, max, required = true) =>
  typeof value === 'string' &&
  value.length <= max &&
  (!required || value.trim().length > 0) &&
  !/[\u0000-\u001f\u007f]/u.test(value);

function runs(value) {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 8 &&
    value.every(
      (run) =>
        exact(run, 'format,href,text') &&
        text(run.text, 600) &&
        ['plain', 'strong', 'emphasis', 'both'].includes(run.format) &&
        (run.href === '' || validContentLink(run.href)),
    )
  );
}

function validBlock(block) {
  switch (block?.blockType) {
    case 'heading':
      return (
        exact(block, 'blockType,level,text') &&
        text(block.text, 300) &&
        ['h2', 'h3', 'h4'].includes(block.level)
      );
    case 'paragraph':
      return exact(block, 'blockType,runs') && runs(block.runs);
    case 'list':
      return (
        exact(block, 'blockType,items,style') &&
        ['unordered', 'ordered'].includes(block.style) &&
        Array.isArray(block.items) &&
        block.items.length >= 1 &&
        block.items.length <= 8 &&
        block.items.every((item) => exact(item, 'runs') && runs(item.runs))
      );
    case 'image':
      return (
        exact(block, 'alt,blockType,caption,media') &&
        validReferenceId(block.media) &&
        text(block.alt, 500) &&
        text(block.caption, 1000, false)
      );
    default:
      return false;
  }
}

// Limites candidatos dimensionados pelas 32 projeções efetivas; autenticação não usa este orçamento.
export function validDraftStructure(value) {
  return (
    exact(value, 'body,categories') &&
    Array.isArray(value.body) &&
    value.body.length <= DRAFT_MAX_BLOCKS &&
    value.body.every(validBlock) &&
    Array.isArray(value.categories) &&
    value.categories.length <= DRAFT_MAX_CATEGORIES &&
    value.categories.every(validReferenceId) &&
    new Set(value.categories).size === value.categories.length &&
    draftJsonBytes(value) <= DRAFT_STRUCTURE_MAX_BYTES
  );
}
