import { createContentCollections } from './content-model.mts';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mts';
import { hasConsistentReadSnapshot } from './native-consistent-read.mts';
import type { ConsistentReadClient } from './native-consistent-read.mts';
import {
  inspectHistoricalRevisionPair,
  readHistoricalDocument,
} from './native-historical-document-reader.mts';
import type { HistoricalDocumentClient } from './native-historical-document-reader.mts';

type ImportProjectionClient = ConsistentReadClient & HistoricalDocumentClient;
type ImportedEntry = NonNullable<Awaited<ReturnType<typeof readHistoricalDocument>>>;

const incompatible = () => new Error('Projeção histórica incompatível.');
const definitions = createContentCollections();
const bodyDefinition = definitions
  .find((item) => item.slug === 'entries')
  ?.fields.find((field) => 'name' in field && field.name === 'body');
if (bodyDefinition?.type !== 'blocks') throw incompatible();
const runField = bodyDefinition.blocks.find((block) => block.slug === 'paragraph')?.fields[0];
const itemField = bodyDefinition.blocks
  .find((block) => block.slug === 'list')
  ?.fields.find((field) => 'name' in field && field.name === 'items');
const blockLimit = bodyDefinition.maxRows;
const runLimit = runField?.type === 'array' ? runField.maxRows : undefined;
const itemLimit = itemField?.type === 'array' ? itemField.maxRows : undefined;
if (
  typeof blockLimit !== 'number' ||
  typeof runLimit !== 'number' ||
  typeof itemLimit !== 'number'
) {
  throw incompatible();
}
const limits = { blockLimit, runLimit, itemLimit };
const projectEntry = (doc: ImportedEntry): unknown =>
  projectPersistedDocument('entries', doc, definitions);

// Read the original persisted semantic representation, not the narrower editor
// contract. Preserve nullable optional fields, labels and ordered relations.
// No rights, authenticity or adoption authorization follows from this read.
async function requireConsistentRead(client: ImportProjectionClient, id: unknown): Promise<number> {
  if (!validReferenceId(id)) throw incompatible();
  if (!(await hasConsistentReadSnapshot(client))) throw incompatible();
  return id;
}

export async function readImportedEntry(
  client: ImportProjectionClient,
  id: unknown,
): Promise<ImportedEntry[]> {
  const documentId = await requireConsistentRead(client, id);
  const doc = await readHistoricalDocument(client, documentId, null, limits);
  if (!doc) return [];
  // Validate every declared field and nested identity using the historical
  // normalizer. Return the raw semantic shape for the existing verifier.
  projectEntry(doc);
  return [doc];
}

// Same consistent snapshot for both reads. The initial adoption policy does
// not silently select a revision from multiple versions or prune history.
export async function inspectImportedRevisionPair(
  client: ImportProjectionClient,
  id: unknown,
): ReturnType<typeof inspectHistoricalRevisionPair> {
  const documentId = await requireConsistentRead(client, id);
  return inspectHistoricalRevisionPair(client, documentId, limits, projectEntry);
}
