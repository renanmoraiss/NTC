import { isDeepStrictEqual } from 'node:util';
import { createContentCollections } from './content-model.mjs';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { hasConsistentReadSnapshot } from './native-consistent-read.mts';
import { readHistoricalDocument } from './native-historical-document-reader.mts';

const definitions = createContentCollections();
const bodyDefinition = definitions.find((item) => item.slug === 'entries').fields.find((field) => field.name === 'body');
const blockLimit = bodyDefinition.maxRows;
const runLimit = bodyDefinition.blocks.find((block) => block.slug === 'paragraph').fields[0].maxRows;
const itemLimit = bodyDefinition.blocks.find((block) => block.slug === 'list').fields.find((field) => field.name === 'items').maxRows;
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
  return readDocument(client, id, null);
}

async function readDocument(client, id, revision) {
  const doc = await readHistoricalDocument(client, id, revision, { blockLimit, runLimit, itemLimit });
  if (!doc) return [];
  // Validate every declared field and nested identity using the historical
  // normalizer. Return the raw semantic shape for the existing verifier.
  projectPersistedDocument('entries', doc, definitions);
  return [doc];
}

// Same consistent snapshot for both reads. The initial adoption policy does
// not silently select a revision from multiple versions or prune history.
export async function inspectImportedRevisionPair(client, id) {
  await requireConsistentRead(client, id);
  const blocked = (reason) => ({ classification: 'blocked', reason, authorized: false });
  const base = await readDocument(client, id, null);
  if (base.length !== 1) return blocked('entry-missing');
  if (base[0]._status !== 'draft') return blocked('not-draft');
  const versions = await client.query(
    `SELECT v.id, v.latest, v.version__status::text AS status,
      (e.created_at IS NOT DISTINCT FROM v.version_created_at
       AND e.updated_at IS NOT DISTINCT FROM v.version_updated_at) AS same_timestamps
     FROM public._entries_v v JOIN public.entries e ON e.id = v.parent_id
     WHERE v.parent_id = $1 ORDER BY v.id DESC LIMIT 2`, [id],
  );
  if (versions.rows.length !== 1)
    return blocked(versions.rows.length ? 'multiple-versions-require-review' : 'snapshot-missing');
  const row = versions.rows[0];
  if (row.latest !== true || row.status !== 'draft' || !validReferenceId(row.id))
    return blocked('snapshot-state');
  if (!row.same_timestamps) return blocked('snapshot-timestamp-divergence');
  const snapshot = await readDocument(client, id, row.id);
  if (snapshot.length !== 1 ||
      !isDeepStrictEqual(projectPersistedDocument('entries', base[0], definitions),
        projectPersistedDocument('entries', snapshot[0], definitions)))
    return blocked('snapshot-content-divergence');
  return { classification: 'revision-pair-matched', revision: row.id, authorized: false };
}
