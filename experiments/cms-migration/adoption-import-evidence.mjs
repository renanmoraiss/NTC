import { fingerprint } from './payload-contract.mjs';
import { classifyManagedDraft } from './institutional-import.mjs';
import { projectPersistedDocument } from './persisted-projection.mjs';

const positive = (id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const hex = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const blocked = (reason) => ({ classification: 'blocked', reason, authorized: false });

// Offline review only. The expected operation and resolved document must
// originate from independently reviewed, trusted migration evidence, never
// from the observed provenance row or an HTTP request. All three lookups
// must be taken in a single consistent snapshot by the future caller.
// This does not grant adoption or establish authenticity of the review source.
export function verifyAdoptionImportEvidence({
  reviewedRecord, expectedDocument, documents, logicalRows, physicalRows, definitions,
} = {}) {
  try {
    if (!reviewedRecord || reviewedRecord.collection !== 'entries' ||
        typeof reviewedRecord.id !== 'string' || !reviewedRecord.id.startsWith('entries:') ||
        reviewedRecord.id.length <= 'entries:'.length || reviewedRecord.id.length > 600 ||
        reviewedRecord.lookup?.field !== 'slug' ||
        reviewedRecord.lookup.value !== reviewedRecord.fields?.slug ||
        !hex(reviewedRecord.sourceFingerprint) || !hex(reviewedRecord.candidateFingerprint) ||
        !positive(expectedDocument?.id) || !positive(expectedDocument.owner) ||
        expectedDocument._status !== 'draft' ||
        expectedDocument.slug !== reviewedRecord.lookup.value ||
        ![documents, logicalRows, physicalRows].every(Array.isArray))
      return blocked('invalid-reviewed-evidence');
    if (documents.length !== 1 || logicalRows.length !== 1 || physicalRows.length !== 1)
      return blocked('missing-or-ambiguous-evidence');

    const intended = projectPersistedDocument('entries', expectedDocument, definitions);
    const observed = projectPersistedDocument('entries', documents[0], definitions);
    if (observed.id !== intended.id) return blocked('document-identity-divergence');
    const physicalKey = 'entries:' + intended.id;
    const logical = logicalRows[0];
    const physical = physicalRows[0];
    const operationFingerprint = fingerprint({
      domain: 'ntc-native-migration-v1', record: reviewedRecord, ownerId: expectedDocument.owner,
    });
    const dataFingerprint = fingerprint(intended.projectedData);
    if (!logical || !physical || !positive(logical.id) ||
        physical.id !== logical.id || fingerprint(logical) !== fingerprint(physical) ||
        logical.physicalKey !== physicalKey)
      return blocked('reverse-provenance-divergence');
    const state = classifyManagedDraft({
      id: reviewedRecord.id, collection: 'entries', lookup: reviewedRecord.lookup,
      operationFingerprint, dataFingerprint,
    }, [observed], [{
      id: logical.logicalKey, collection: logical.contentCollection, documentId: logical.documentId,
      operationFingerprint: logical.operationFingerprint, dataFingerprint: logical.dataFingerprint,
    }]);
    if (state !== 'same-candidate') return blocked(state);
    return { classification: 'import-evidence-matched', reason: null, authorized: false };
  } catch {
    return blocked('invalid-reviewed-evidence');
  }
}
