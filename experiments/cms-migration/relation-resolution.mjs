import { compileInstitutionalBatch, classifyManagedDraft } from './institutional-import.mjs';
import { projectPersistedDocument } from './persisted-projection.mjs';
import { resolveReviewedRelations } from './relation-resolution-core.mts';

export { relationOperationFingerprint } from './relation-resolution-core.mts';

// Read-only adapter. The compiler, projector and evidence remain trusted local inputs.
// This does not acquire a database snapshot or grant import authority.
export function resolveInstitutionalRelations(
  contract,
  identities,
  definitions,
  operationId,
  evidence,
) {
  const batch = compileInstitutionalBatch(contract, identities, definitions);
  return resolveReviewedRelations(batch, operationId, evidence, {
    project: (collection, document) => projectPersistedDocument(collection, document, definitions),
    classify: classifyManagedDraft,
  });
}
