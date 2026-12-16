import { createContentCollections } from './content-model.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { fingerprint } from './cms-migration/payload-contract.mjs';
import { readImportedEntry, inspectImportedRevisionPair } from './native-import-projection.mts';
import { verifyAdoptionImportEvidence } from './cms-migration/adoption-import-evidence.mjs';
import { inspectHistoricalDependencies, type HistoricalEvidenceServices, type DependencyInspection } from './native-adoption-provenance-core.mts';
import type { HistoricalProjectionClient } from './native-import-projection-core.mts';
import { normalizeImportEvidence } from './native-historical-adapter-contract.mts';
export { readAdoptionProvenanceRows } from './native-provenance-reader.mts';

const definitions = createContentCollections();
const services: HistoricalEvidenceServices = {
  project: (collection, doc) => projectPersistedDocument(collection, doc, definitions),
  fingerprint,
  readImportedEntry,
  inspectImportedRevisionPair,
  verifyAdoptionImportEvidence: (input) => normalizeImportEvidence(verifyAdoptionImportEvidence({ ...input, definitions })),
};

// Preserve the reviewed semantic profile and the existing internal entry point.
export async function inspectImportedDependencies(client: HistoricalProjectionClient, input: unknown = {}): Promise<DependencyInspection> {
  return inspectHistoricalDependencies(client, input, services);
}
