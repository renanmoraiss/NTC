import type { DraftBlock, DraftRun } from '../../native-draft-structure-contract.mts';

// An unfinished image field is permitted only in the local form, never in a persisted draft.
export type EditableBlock = Exclude<DraftBlock, { blockType: 'image' }> |
  (Omit<Extract<DraftBlock, { blockType: 'image' }>, 'media'> & { media: number | '' });
export type BlockType = EditableBlock['blockType'];
export const blockTypes = ['paragraph', 'heading', 'list', 'image'] as const satisfies readonly BlockType[];
export const runFormats = ['plain', 'strong', 'emphasis', 'both'] as const satisfies readonly DraftRun['format'][];
export const headingLevels = ['h2', 'h3', 'h4'] as const;
export const listStyles = ['unordered', 'ordered'] as const;
export function isChoice<T extends string>(value: string, choices: readonly T[]): value is T {
  return choices.some(choice => choice === value);
}
export const emptyRun = (): DraftRun => ({ text: '', format: 'plain', href: '' });

export function newBlock(type: BlockType): EditableBlock {
  switch (type) {
    case 'paragraph': return { blockType: type, runs: [emptyRun()] };
    case 'heading': return { blockType: type, text: '', level: 'h2' };
    case 'list': return { blockType: type, style: 'unordered', items: [{ runs: [emptyRun()] }] };
    case 'image': return { blockType: type, media: '', alt: '', caption: '' };
  }
}

export function replaceAt<T>(items: readonly T[], index: number, value: T): T[] {
  return items.map((item, position) => position === index ? value : item);
}

export function moveBlock(body: readonly EditableBlock[], index: number, offset: -1 | 1): EditableBlock[] | null {
  if (!Number.isInteger(index) || (offset !== -1 && offset !== 1) || index < 0 || index >= body.length) return null;
  const target = index + offset;
  const first = body[index];
  const second = body[target];
  if (!first || !second || target < 0 || target >= body.length) return null;
  const next = [...body];
  next[index] = second;
  next[target] = first;
  return next;
}
