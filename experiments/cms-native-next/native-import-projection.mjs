import { createContentCollections } from './content-model.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { createHistoricalProjectionReader } from './native-import-projection-core.mts';

const definitions = createContentCollections();
const bodyDefinition = definitions.find((item) => item.slug === 'entries').fields.find((field) => field.name === 'body');
const blockLimit = bodyDefinition.maxRows;
const runLimit = bodyDefinition.blocks.find((block) => block.slug === 'paragraph').fields[0].maxRows;
const itemLimit = bodyDefinition.blocks.find((block) => block.slug === 'list').fields.find((field) => field.name === 'items').maxRows;

// Keep the original semantic normalizer and schema-derived limits.
export const { readImportedEntry, inspectImportedRevisionPair } = createHistoricalProjectionReader(
  { blockLimit, runLimit, itemLimit },
  (doc) => projectPersistedDocument('entries', doc, definitions),
);
