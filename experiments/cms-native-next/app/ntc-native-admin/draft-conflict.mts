import { fieldsFromDraft, type Draft, type DraftFields } from './draft-editor-contract.mts';

export const conflictFields = [
  ['title', 'Título'],
  ['summary', 'Resumo'],
  ['body', 'Blocos de conteúdo'],
  ['categoryText', 'Categorias (IDs)'],
] as const;
export type ConflictField = (typeof conflictFields)[number][0];
export type ConflictResolution = { current: Draft; selected: ConflictField[] };

export function isFrozenDraft(draft: Draft): boolean {
  return draft.reviewState === 'submitted' || draft.reviewState === 'approved';
}

// A escolha local altera somente o formulário, nunca a revisão persistida.
// Campos estruturados são copiados como conjuntos, sem mesclar itens individuais.
export function resolveConflictFields(current: Draft, local: DraftFields, selected: readonly ConflictField[]): DraftFields {
  const next = fieldsFromDraft(current);
  if (isFrozenDraft(current)) return next;
  if (selected.includes('title')) next.title = local.title;
  if (selected.includes('summary')) next.summary = local.summary;
  if (selected.includes('body')) next.body = local.body;
  if (selected.includes('categoryText')) next.categoryText = local.categoryText;
  return next;
}
