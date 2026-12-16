import { createContentCollections } from './content-model.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { fingerprint } from './cms-migration/payload-contract.mjs';
import { readImportedEntry, inspectImportedRevisionPair } from './native-import-projection.mjs';
import { verifyAdoptionImportEvidence } from './cms-migration/adoption-import-evidence.mjs';
import { inspectHistoricalDependencies } from './native-adoption-provenance-core.mts';
export { readAdoptionProvenanceRows } from './native-provenance-reader.mts';

const definitions = createContentCollections();
const services = {
  project: (collection, doc) => projectPersistedDocument(collection, doc, definitions),
  fingerprint,
  readImportedEntry,
  inspectImportedRevisionPair,
  verifyAdoptionImportEvidence: (input) => verifyAdoptionImportEvidence({ ...input, definitions }),
};

// Preserve the reviewed semantic profile and the existing internal entry point.
export async function inspectImportedDependencies(client, input = {}) {
  return inspectHistoricalDependencies(client, input, services);
}
