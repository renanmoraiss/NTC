import { compileInstitutionalBatch, classifyManagedDraft } from './institutional-import.mts';
import { projectPersistedDocument } from './persisted-projection.mts';
import { resolveReviewedRelations } from './relation-resolution-core.mts';

export { relationOperationFingerprint } from './relation-resolution-core.mts';

type BatchInputs = Parameters<typeof compileInstitutionalBatch>;
type ProjectionDefinitions = Parameters<typeof projectPersistedDocument>[2];
type ResolutionInputs = Parameters<typeof resolveReviewedRelations>;

// Read-only adapter. The compiler, projector and evidence remain trusted local inputs.
// This does not acquire a database snapshot or grant import authority.
export function resolveInstitutionalRelations(
  contract: BatchInputs[0],
  identities: BatchInputs[1],
  definitions: BatchInputs[2] & ProjectionDefinitions,
  operationId: ResolutionInputs[1],
  evidence: ResolutionInputs[2],
) {
  const batch = compileInstitutionalBatch(contract, identities, definitions);
  return resolveReviewedRelations(batch, operationId, evidence, {
    project: (collection, document) => projectPersistedDocument(collection, document, definitions),
    classify: classifyManagedDraft,
  });
}
