import { createContentCollections } from './content-model.mts';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { hasConsistentReadSnapshot } from './native-consistent-read.mts';
import { inspectHistoricalRevisionPair, readHistoricalDocument } from './native-historical-document-reader.mts';

const definitions = createContentCollections();
const bodyDefinition = definitions.find((item) => item.slug === 'entries').fields.find((field) => field.name === 'body');
const blockLimit = bodyDefinition.maxRows;
const runLimit = bodyDefinition.blocks.find((block) => block.slug === 'paragraph').fields[0].maxRows;
const itemLimit = bodyDefinition.blocks.find((block) => block.slug === 'list').fields.find((field) => field.name === 'items').maxRows;
const limits = { blockLimit, runLimit, itemLimit };
const projectEntry = (doc) => projectPersistedDocument('entries', doc, definitions);
const incompatible = () => new Error('Projeção histórica incompatível.');

// Read the original persisted semantic representation, not the narrower editor
// contract. Preserve nullable optional fields, labels and ordered relations.
// No rights, authenticity or adoption authorization follows from this read.
async function requireConsistentRead(client, id) {
  if (!validReferenceId(id)) throw incompatible();
  if (!(await hasConsistentReadSnapshot(client))) throw incompatible();
}

export async function readImportedEntry(client, id) {
  await requireConsistentRead(client, id);
  const doc = await readHistoricalDocument(client, id, null, limits);
  if (!doc) return [];
  // Validate every declared field and nested identity using the historical
  // normalizer. Return the raw semantic shape for the existing verifier.
  projectEntry(doc);
  return [doc];
}

// Same consistent snapshot for both reads. The initial adoption policy does
// not silently select a revision from multiple versions or prune history.
export async function inspectImportedRevisionPair(client, id) {
  await requireConsistentRead(client, id);
  return inspectHistoricalRevisionPair(client, id, limits, projectEntry);
}
