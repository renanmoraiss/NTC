import { createContentCollections } from './content-model.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { createHistoricalProjectionReader } from './native-import-projection-core.mts';
import { readHistoricalProjectionLimits } from './native-historical-adapter-contract.mts';

const definitions = createContentCollections();

// Keep the original semantic normalizer and schema-derived limits.
export const { readImportedEntry, inspectImportedRevisionPair } = createHistoricalProjectionReader(
  readHistoricalProjectionLimits(definitions),
  (doc) => projectPersistedDocument('entries', doc, definitions),
);
