import { validEditorialSlug as validSlug } from '../cms-content/editorial-routes.mts';
import { DRAFT_MAX_BLOCKS, DRAFT_MAX_CATEGORIES, validDraftStructure, validReferenceId as validId, type DraftStructure } from './native-draft-structure-contract.mts';

export { validId, validSlug };
type Revision = { id: number; revision: number };
type Round = Revision & { round: number };
type ConfirmedRound = Round & { confirmed: true };
type OptionalStructure = DraftStructure | { body?: never; categories?: never };
type EditorialText = { title: string; summary: string };
type DraftCommandShape =
  | { command: 'session-check' }
  | { command: 'get' | 'repair-check' | 'publish-check' | 'publication' | 'unpublish-check' | 'return-check'; slug: string }
  | (ConfirmedRound & { command: 'unpublish'; publishedRevision: number })
  | (ConfirmedRound & { command: 'publish' | 'return' })
  | (ConfirmedRound & { command: 'repair'; positions: number[]; categoryPositions: number[] })
  | { command: 'publication-history'; id: number; before: number }
  | { command: 'publication-provenance'; id: number; target: number }
  | (Revision & { command: 'history' })
  | (Round & { command: 'media'; after: number })
  | (Round & { command: 'preview' | 'submit' })
  | (Round & { command: 'decide'; decision: 'approve' | 'reject' })
  | (Revision & { command: 'compare' | 'restore'; target: number })
  | (EditorialText & OptionalStructure & { command: 'create'; kind: 'page' | 'post'; slug: string })
  | (EditorialText & OptionalStructure & Revision & { command: 'update' });

type SplitCommand<T> = T extends { command: infer C extends string }
  ? C extends string ? Omit<T, 'command'> & { command: C } : never : never;
export type DraftCommand = SplitCommand<DraftCommandShape>;

type RecordData = Record<string, unknown>;
const record = (value: unknown): value is RecordData => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value: RecordData, keys: string): boolean => Object.keys(value).sort().join(',') === keys;
export const text = (value: unknown, max: number, required = false): value is string =>
  typeof value === 'string' &&
  value === value.trim() &&
  value.length <= max &&
  (!required || value.length > 0) &&
  !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });

export const emptyStructure = (): DraftStructure => ({ body: [], categories: [] });
export function commandStructure(data: RecordData): { body: unknown; categories: unknown } | null {
  if (!Object.hasOwn(data, 'body') && !Object.hasOwn(data, 'categories')) return null;
  return { body: data.body, categories: data.categories };
}
function fieldsWithStructure(data: RecordData, keys: string): boolean {
  const structure = commandStructure(data);
  return structure ? fields(data, 'body,categories,' + keys) && validDraftStructure(structure) : fields(data, keys);
}
function validPositions(value: unknown, max: number): value is number[] {
  if (!Array.isArray(value)) return false;
  const positions: unknown[] = value;
  return positions.length <= max && positions.every((position, index) => {
    const previous = positions[index - 1];
    return validId(position) && position <= max && (index === 0 || (validId(previous) && position > previous));
  });
}

// Validação de entrada; não comprova autoridade, revisão ou estado persistido.
export function validDraftCommand(data: unknown): data is DraftCommand {
  if (!record(data)) return false;
  const command = data.command;
  if (command === 'session-check') return fields(data, 'command');
  if (command === 'get' || command === 'repair-check' || command === 'publish-check' || command === 'publication' || command === 'unpublish-check' || command === 'return-check') {
    return fields(data, 'command,slug') && validSlug(data.slug);
  }
  if (command === 'unpublish') {
    return fields(data, 'command,confirmed,id,publishedRevision,revision,round') && data.confirmed === true &&
      validId(data.id) && validId(data.revision) && validId(data.publishedRevision) &&
      data.publishedRevision > data.revision && validId(data.round);
  }
  if (command === 'publish' || command === 'return') {
    return fields(data, 'command,confirmed,id,revision,round') && data.confirmed === true &&
      validId(data.id) && validId(data.revision) && validId(data.round);
  }
  if (command === 'repair') {
    return fields(data, 'categoryPositions,command,confirmed,id,positions,revision,round') && data.confirmed === true &&
      validId(data.id) && validId(data.revision) && (data.round === 0 || validId(data.round)) &&
      validPositions(data.positions, DRAFT_MAX_BLOCKS) && validPositions(data.categoryPositions, DRAFT_MAX_CATEGORIES) &&
      data.positions.length + data.categoryPositions.length > 0;
  }
  if (command === 'publication-history') return fields(data, 'before,command,id') && validId(data.id) && (data.before === 0 || validId(data.before));
  if (command === 'publication-provenance') return fields(data, 'command,id,target') && validId(data.id) && validId(data.target);
  if (command === 'history') return fields(data, 'command,id,revision') && validId(data.id) && validId(data.revision);
  if (command === 'media') {
    return fields(data, 'after,command,id,revision,round') && validId(data.id) && validId(data.revision) &&
      (data.round === 0 || validId(data.round)) && (data.after === 0 || validId(data.after));
  }
  if (command === 'preview' || command === 'submit' || command === 'decide') {
    const deciding = command === 'decide';
    const keys = deciding ? 'command,decision,id,revision,round' : 'command,id,revision,round';
    return fields(data, keys) && validId(data.id) && validId(data.revision) && (data.round === 0 || validId(data.round)) &&
      (!deciding || (validId(data.round) && (data.decision === 'approve' || data.decision === 'reject')));
  }
  if (command === 'compare' || command === 'restore') {
    return fields(data, 'command,id,revision,target') && validId(data.id) && validId(data.revision) && validId(data.target) && data.target < data.revision;
  }
  if (!text(data.title, 300, true) || !text(data.summary, 600)) return false;
  if (command === 'create') return fieldsWithStructure(data, 'command,kind,slug,summary,title') && validSlug(data.slug) && (data.kind === 'page' || data.kind === 'post');
  return command === 'update' && fieldsWithStructure(data, 'command,id,revision,summary,title') && validId(data.id) && validId(data.revision);
}
