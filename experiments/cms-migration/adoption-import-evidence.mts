import { fingerprint } from './payload-contract.mts';
import { classifyManagedDraft } from './institutional-import.mts';
import { projectPersistedDocument } from './persisted-projection.mts';

type EvidenceInput = {
  reviewedRecord?: unknown;
  expectedDocument?: unknown;
  documents?: unknown;
  logicalRows?: unknown;
  physicalRows?: unknown;
  definitions?: unknown;
};

type BlockReason =
  | 'invalid-reviewed-evidence'
  | 'missing-or-ambiguous-evidence'
  | 'document-identity-divergence'
  | 'reverse-provenance-divergence'
  | Exclude<ReturnType<typeof classifyManagedDraft>, 'same-candidate'>;
type Blocked = { classification: 'blocked'; reason: BlockReason; authorized: false };
type EvidenceResult =
  Blocked | { classification: 'import-evidence-matched'; reason: null; authorized: false };

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const positive = (id: unknown): id is number =>
  typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const hex = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const blocked = (reason: BlockReason): Blocked => ({
  classification: 'blocked',
  reason,
  authorized: false,
});

// Offline review only. The expected operation and resolved document must
// originate from independently reviewed, trusted migration evidence, never
// from the observed provenance row or an HTTP request. All three lookups
// must be taken in a single consistent snapshot by the future caller.
// This does not grant adoption or establish authenticity of the review source.
export function verifyAdoptionImportEvidence({
  reviewedRecord,
  expectedDocument,
  documents,
  logicalRows,
  physicalRows,
  definitions,
}: EvidenceInput = {}): EvidenceResult {
  try {
    if (!record(reviewedRecord)) return blocked('invalid-reviewed-evidence');
    const { lookup, fields } = reviewedRecord;
    if (
      reviewedRecord.collection !== 'entries' ||
      typeof reviewedRecord.id !== 'string' ||
      !reviewedRecord.id.startsWith('entries:') ||
      reviewedRecord.id.length <= 'entries:'.length ||
      reviewedRecord.id.length > 600 ||
      !record(lookup) ||
      lookup.field !== 'slug' ||
      !record(fields) ||
      lookup.value !== fields.slug ||
      !hex(reviewedRecord.sourceFingerprint) ||
      !hex(reviewedRecord.candidateFingerprint) ||
      !record(expectedDocument) ||
      !positive(expectedDocument.id) ||
      !positive(expectedDocument.owner) ||
      expectedDocument._status !== 'draft' ||
      expectedDocument.slug !== lookup.value ||
      !array(documents) ||
      !array(logicalRows) ||
      !array(physicalRows)
    )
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
      domain: 'ntc-native-migration-v1',
      record: reviewedRecord,
      ownerId: expectedDocument.owner,
    });
    const dataFingerprint = fingerprint(intended.projectedData);
    if (
      !record(logical) ||
      !record(physical) ||
      !positive(logical.id) ||
      physical.id !== logical.id ||
      fingerprint(logical) !== fingerprint(physical) ||
      logical.physicalKey !== physicalKey
    )
      return blocked('reverse-provenance-divergence');
    const state = classifyManagedDraft(
      {
        id: reviewedRecord.id,
        collection: 'entries',
        lookup,
        operationFingerprint,
        dataFingerprint,
      },
      [observed],
      [
        {
          id: logical.logicalKey,
          collection: logical.contentCollection,
          documentId: logical.documentId,
          operationFingerprint: logical.operationFingerprint,
          dataFingerprint: logical.dataFingerprint,
        },
      ],
    );
    if (state !== 'same-candidate') return blocked(state);
    return { classification: 'import-evidence-matched', reason: null, authorized: false };
  } catch {
    return blocked('invalid-reviewed-evidence');
  }
}
