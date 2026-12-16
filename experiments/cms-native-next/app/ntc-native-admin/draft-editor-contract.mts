import { DRAFT_MAX_BLOCKS, DRAFT_MAX_CATEGORIES, validDraftStructure, validReferenceId, type DraftStructure } from '../../native-draft-structure-contract.mts';
import type { EditableBlock } from './draft-block-fields.mts';

export type ReviewState = 'editing' | 'submitted' | 'approved' | 'rejected';
export type Review = { reviewState: ReviewState; reviewRound: number; reviewAllowed: boolean };
export type Draft = DraftStructure & Review & { id: number; revision: number; status: 'draft'; kind: 'page' | 'post'; slug: string; title: string; summary: string };
export type DraftFields = { slug: string; kind: Draft['kind']; title: string; summary: string; body: EditableBlock[]; categoryText: string };
export type PublicationPlan = { id: number; revision: number; round: number; slug: string };
export type RepairPlan = { id: number; revision: number; round: number; positions: number[]; categoryPositions: number[] };
export const provenanceLabels = { verified: 'Verificada', indeterminate: 'Indeterminada', inconsistent: 'Inconsistente' } as const;
export type PublicationHistoryItem = { publishedRevision: number; classification: keyof typeof provenanceLabels; current: boolean };
export type PublicationHistory = { id: number; docs: PublicationHistoryItem[]; next: number | null };
export type HistoryItem = { revision: number; title: string };
export type History = Review & { id: number; revision: number; versions: HistoryItem[] };
export type Comparison = { current: Draft; previous: Draft };
export type MediaItem = { id: number; title: string; alt: string };
export type MediaPage = { id: number; revision: number; round: number; docs: MediaItem[]; next: number | null };
export const empty: DraftFields = { slug: '', kind: 'page', title: '', summary: '', body: [], categoryText: '' };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const positive = (value: unknown): value is number => integer(value) && value > 0;
const exact = (value: Record<string, unknown>, keys: string) => Object.keys(value).sort().join(',') === keys;

export function parseCategories(text: string): number[] | null {
  const value = text.trim();
  if (!value) return [];
  if (!/^\d+(?:\s*,\s*\d+)*$/.test(value)) return null;
  return value.split(',').map(Number);
}

export function writeRequest(fields: DraftFields, loaded: Pick<Draft, 'id' | 'revision'> | null) {
  const { slug, kind, title, summary, body, categoryText } = fields;
  const structure = { body, categories: parseCategories(categoryText) };
  const data = loaded
    ? { command: 'update' as const, id: loaded.id, revision: loaded.revision, title, summary, ...structure }
    : { command: 'create' as const, slug, kind, title, summary, ...structure };
  return { data, structure };
}

export function validReview(data: unknown): data is Review {
  return record(data) &&
    (data.reviewState === 'editing' || data.reviewState === 'submitted' || data.reviewState === 'approved' || data.reviewState === 'rejected') &&
    integer(data.reviewRound) && data.reviewRound >= 0 && data.reviewRound <= 2147483647 &&
    (data.reviewState === 'editing' || data.reviewRound > 0) && typeof data.reviewAllowed === 'boolean' &&
    (!data.reviewAllowed || data.reviewState === 'submitted');
}

export function validDraft(data: unknown): data is Draft {
  return record(data) && positive(data.id) && positive(data.revision) && data.status === 'draft' &&
    (data.kind === 'page' || data.kind === 'post') && typeof data.slug === 'string' && data.slug.length <= 160 &&
    typeof data.title === 'string' && data.title.length <= 300 && typeof data.summary === 'string' && data.summary.length <= 600 &&
    validDraftStructure({ body: data.body, categories: data.categories }) && validReview(data);
}

export function validPublication(data: unknown, slug: string): data is PublicationPlan {
  return record(data) && validReferenceId(data.id) && validReferenceId(data.revision) && validReferenceId(data.round) && data.slug === slug;
}

function validPositions(value: unknown, max: number): value is number[] {
  if (!Array.isArray(value) || value.length > max) return false;
  let last = 0;
  for (const item of value) {
    if (!validReferenceId(item) || item > max || item <= last) return false;
    last = item;
  }
  return true;
}

export function validRepairPlan(data: unknown): data is RepairPlan {
  return record(data) && validReferenceId(data.id) && validReferenceId(data.revision) &&
    (data.round === 0 || validReferenceId(data.round)) && validPositions(data.positions, DRAFT_MAX_BLOCKS) &&
    validPositions(data.categoryPositions, DRAFT_MAX_CATEGORIES) && data.positions.length + data.categoryPositions.length > 0;
}

export function validPublicationHistory(data: unknown, id: number, before: number): data is PublicationHistory {
  if (!record(data) || data.id !== id || !exact(data, 'docs,id,next') || !Array.isArray(data.docs) || data.docs.length > 5) return false;
  let previous = before === 0 ? Infinity : before;
  let current = 0;
  for (const item of data.docs) {
    if (!record(item) || !exact(item, 'classification,current,publishedRevision') || !validReferenceId(item.publishedRevision) ||
        item.publishedRevision >= previous || typeof item.classification !== 'string' || !Object.hasOwn(provenanceLabels, item.classification) || typeof item.current !== 'boolean') return false;
    previous = item.publishedRevision;
    if (item.current) current++;
  }
  return current <= 1 && (data.next === null || (data.docs.length === 5 && data.next === previous));
}

export function validHistory(data: unknown, loaded: Pick<Draft, 'id' | 'revision'> | null): data is History {
  if (!loaded || !record(data) || data.id !== loaded.id || data.revision !== loaded.revision ||
      !Array.isArray(data.versions) || data.versions.length === 0 || data.versions.length > 10) return false;
  let previous = Infinity;
  for (const [index, item] of data.versions.entries()) {
    if (!record(item) || !positive(item.revision) || (index === 0 ? item.revision !== loaded.revision : item.revision >= previous) ||
        typeof item.title !== 'string' || item.title.length === 0 || item.title.length > 300) return false;
    previous = item.revision;
  }
  return validReview(data);
}

export function validComparison(data: unknown, loaded: Pick<Draft, 'id' | 'revision'>, target: number): data is Comparison {
  return record(data) && validDraft(data.current) && validDraft(data.previous) &&
    data.current.id === loaded.id && data.previous.id === loaded.id && data.current.revision === loaded.revision &&
    data.previous.revision === target && target < loaded.revision && data.current.slug === data.previous.slug && data.current.kind === data.previous.kind;
}

export function validMediaPage(page: unknown, loaded: Pick<Draft, 'id' | 'revision' | 'reviewRound'>, after: number): page is MediaPage {
  if (!record(page) || page.id !== loaded.id || page.revision !== loaded.revision || page.round !== loaded.reviewRound ||
      !Array.isArray(page.docs) || page.docs.length > 20) return false;
  let previous = after;
  for (const item of page.docs) {
    if (!record(item) || !validReferenceId(item.id) || item.id <= previous || typeof item.title !== 'string' || item.title.length === 0 || item.title.length > 300 ||
        typeof item.alt !== 'string' || item.alt.trim().length === 0 || item.alt.length > 500) return false;
    previous = item.id;
  }
  return page.next === null || (page.docs.length === 20 && page.next === previous);
}

type Content = Pick<DraftFields, 'slug' | 'kind' | 'title' | 'summary' | 'body'> & { categories: number[] | null };
export function sameContent(left: Content, right: Content): boolean {
  return left.slug === right.slug && left.kind === right.kind && left.title === right.title && left.summary === right.summary &&
    JSON.stringify(left.body) === JSON.stringify(right.body) && JSON.stringify(left.categories) === JSON.stringify(right.categories);
}

export function fieldsFromDraft(draft: Draft): DraftFields {
  return { slug: draft.slug, kind: draft.kind, title: draft.title, summary: draft.summary, body: draft.body, categoryText: draft.categories.join(', ') };
}

export function sameRevision(left: Draft, right: Draft): boolean {
  return left.id === right.id && left.revision === right.revision && left.reviewRound === right.reviewRound &&
    left.reviewState === right.reviewState && left.reviewAllowed === right.reviewAllowed && sameContent(left, right);
}
