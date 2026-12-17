import assert from 'node:assert/strict';
import type { AdoptionInspection, AdoptionPreflightClient } from './native-adoption-preflight.mts';
import type { writeDraftStructure } from './native-draft-structure-writer.mts';

type FixtureClient = {
  query(sql: string, values?: (string | number | number[])[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
type InspectionPorts = {
  inspect(client: AdoptionPreflightClient, id: unknown): Promise<AdoptionInspection>;
  writeStructure: typeof writeDraftStructure;
};

export function readAdoptionFixtureId(row: unknown): number {
  assert.ok(typeof row === 'object' && row !== null && 'id' in row);
  assert.ok(typeof row.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0);
  return row.id;
}

// The caller owns the connection and outer rollback. Preserve its transaction order.
export async function proveAdoptionInspection(
  inspection: FixtureClient,
  { ownId, draftId, owner }: { ownId: number; draftId: number; owner: number },
  { inspect, writeStructure }: InspectionPorts,
): Promise<void> {
  await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const types = await inspection.query(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
    WHERE table_schema = 'public' AND (
      (table_name = 'entries' AND column_name IN
        ('source_date', 'source_modified', 'publication_date', 'created_at', 'updated_at'))
      OR (table_name = '_entries_v' AND column_name IN
        ('version_source_date', 'version_source_modified', 'version_publication_date',
         'version_created_at', 'version_updated_at'))
    )`,
  );
  assert.equal(types.rowCount, 10);
  for (const column of types.rows) {
    assert.ok(typeof column === 'object' && column !== null && 'column_name' in column && typeof column.column_name === 'string' && 'data_type' in column);
    const source = /source_(date|modified)$/.test(column.column_name);
    assert.equal(column.data_type, source ? 'character varying' : 'timestamp with time zone');
  }
  const published = await inspect(inspection, ownId);
  assert.equal(published.classification, 'blocked');
  assert.ok(published.reasons.includes('not-draft'));
  const candidate = await inspect(inspection, draftId);
  assert.equal(candidate.authorized, false);
  assert.ok(['blocked', 'structural-candidate'].includes(candidate.classification));
  assert.deepEqual(await inspect(inspection, draftId), candidate);
  await inspection.query('COMMIT');

  // Divergência e metadados de origem em fixture nativa: nunca converter
  // em candidato estrutural removendo os campos que não sabemos preservar.
  await inspection.query('BEGIN');
  const changed = await inspection.query(
    "UPDATE public.entries SET source_date = '2020-01-01T00:00:00Z' WHERE id = $1",
    [draftId],
  );
  assert.equal(changed.rowCount, 1);
  const historical = await inspect(inspection, draftId);
  assert.equal(historical.classification, 'blocked');
  assert.equal(historical.authorized, false);
  assert.ok(historical.reasons.includes('source-metadata-requires-preservation'));
  if (historical.revision !== null)
    assert.ok(historical.reasons.includes('snapshot-scalar-divergence'));
  await inspection.query('ROLLBACK');

  const preserved = await inspection.query(
    'SELECT source_date FROM public.entries WHERE id = $1', [draftId],
  );
  assert.deepEqual(preserved.rows, [{ source_date: null }]);
  assert.equal((await inspection.query(
    'SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = ANY($1::integer[])',
    [[ownId, draftId]],
  )).rowCount, 0);
  await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.deepEqual(await inspect(inspection, draftId), candidate);
  await inspection.query('COMMIT');
  console.log('OK: inspeção de adoção em SQL somente leitura, metadados bloqueados e nenhum marcador criado.');

  // Fixture isolada em rollback: construir um par exato e provar a
  // classificação positiva, os hashes e a sensibilidade aos metadados.
  await inspection.query('BEGIN');
  const seeded = await inspection.query(
    `INSERT INTO public.entries (owner_id, slug, title, kind, summary, _status)
    VALUES ($1, 'native-adoption-digest-ci', 'Origem sintética', 'page', '', 'draft')
    RETURNING id`, [owner],
  );
  assert.equal(seeded.rowCount, 1);
  const evidenceId = readAdoptionFixtureId(seeded.rows[0]);
  const snapshot = await inspection.query(
    `INSERT INTO public._entries_v (
      parent_id, version_owner_id, version_slug, version_title, version_kind,
      version_summary, version_created_at, version_updated_at, version__status, latest
    ) SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
      summary, created_at, updated_at, 'draft', true FROM public.entries
      WHERE id = $1 RETURNING id`, [evidenceId],
  );
  assert.equal(snapshot.rowCount, 1);
  const revision = readAdoptionFixtureId(snapshot.rows[0]);
  await writeStructure(inspection, evidenceId, revision, {
    body: [{ blockType: 'heading', text: 'Origem íntegra', level: 'h2' }],
    categories: [],
  });
  const initial = await inspect(inspection, evidenceId);
  assert.ok(initial.evidence !== null);
  assert.equal(initial.classification, 'structural-candidate');
  assert.equal(initial.authorized, false);
  assert.equal(initial.revision, revision);
  assert.equal(initial.evidence.profile, 'ntc-adoption-jsonb-v1');
  assert.match(initial.evidence.baseDigest, /^[a-f0-9]{64}$/);
  assert.equal(initial.evidence.matches, true);
  assert.equal(initial.evidence.baseDigest, initial.evidence.snapshotDigest);

  // Datas históricas são texto: preservar grafia, fuso e precisão originais.
  // Timestamps reais de publicação/criação/alteração usam epoch SQL.
  for (const [baseField, versionField] of [
    ['source_date', 'version_source_date'],
    ['source_modified', 'version_source_modified'],
  ]) {
    await inspection.query('SAVEPOINT adoption_metadata');
    const timestamp = '2020-01-01T12:34:56.123456Z';
    assert.equal((await inspection.query(
      'UPDATE public.entries SET ' + baseField + ' = $2 WHERE id = $1',
      [evidenceId, timestamp],
    )).rowCount, 1);
    const divergent = await inspect(inspection, evidenceId);
    assert.ok(divergent.evidence !== null);
    assert.equal(divergent.classification, 'blocked');
    assert.equal(divergent.evidence.matches, false);
    assert.notEqual(divergent.evidence.baseDigest, initial.evidence.baseDigest);
    assert.equal(divergent.evidence.snapshotDigest, initial.evidence.snapshotDigest);
    assert.ok(divergent.reasons.includes('source-metadata-requires-preservation'));
    assert.ok(divergent.reasons.includes('snapshot-scalar-divergence'));
    assert.equal((await inspection.query(
      'UPDATE public._entries_v SET ' + versionField + ' = $2 WHERE id = $1',
      [revision, timestamp],
    )).rowCount, 1);
    const matched = await inspect(inspection, evidenceId);
    assert.ok(matched.evidence !== null);
    assert.equal(matched.evidence.matches, true);
    assert.equal(matched.evidence.baseDigest, divergent.evidence.baseDigest);
    assert.equal(matched.classification, 'blocked');
    assert.equal(matched.authorized, false);
    assert.deepEqual(matched.reasons, ['source-metadata-requires-preservation']);
    // Mesmo instante se interpretado como data, mas grafia histórica distinta.
    // Uma conversão para timestamp perderia a diferença e produziria o mesmo hash.
    const equivalentInstant = '2020-01-01T09:34:56.123456-03:00';
    assert.equal((await inspection.query(
      'UPDATE public._entries_v SET ' + versionField + ' = $2 WHERE id = $1',
      [revision, equivalentInstant],
    )).rowCount, 1);
    const literal = await inspect(inspection, evidenceId);
    assert.ok(literal.evidence !== null);
    assert.equal(literal.classification, 'blocked');
    assert.equal(literal.evidence.matches, false);
    assert.equal(literal.evidence.baseDigest, matched.evidence.baseDigest);
    assert.notEqual(literal.evidence.snapshotDigest, matched.evidence.snapshotDigest);
    assert.ok(literal.reasons.includes('snapshot-scalar-divergence'));
    const stored = await inspection.query(
      'SELECT ' + versionField + ' AS original FROM public._entries_v WHERE id = $1',
      [revision],
    );
    assert.deepEqual(stored.rows, [{ original: equivalentInstant }]);
    await inspection.query('ROLLBACK TO SAVEPOINT adoption_metadata');
    await inspection.query('RELEASE SAVEPOINT adoption_metadata');
    assert.deepEqual(await inspect(inspection, evidenceId), initial);
  }

  // Campo de publicação é timestamp real; preserva precisão do schema e
  // normaliza apenas a representação do mesmo instante, sem mudar o status.
  await inspection.query('SAVEPOINT adoption_publication_date');
  assert.equal((await inspection.query(
    "UPDATE public.entries SET publication_date = '2020-01-01T12:34:56.123Z' WHERE id = $1",
    [evidenceId],
  )).rowCount, 1);
  const publicationDivergence = await inspect(inspection, evidenceId);
  assert.ok(publicationDivergence.evidence !== null);
  assert.equal(publicationDivergence.evidence.matches, false);
  assert.equal(publicationDivergence.evidence.snapshotDigest, initial.evidence.snapshotDigest);
  assert.equal((await inspection.query(
    "UPDATE public._entries_v SET version_publication_date = '2020-01-01T09:34:56.123-03:00' WHERE id = $1",
    [revision],
  )).rowCount, 1);
  const publicationMatched = await inspect(inspection, evidenceId);
  assert.ok(publicationMatched.evidence !== null);
  assert.equal(publicationMatched.evidence.matches, true);
  assert.equal(publicationMatched.classification, 'blocked');
  assert.deepEqual(publicationMatched.reasons, ['source-metadata-requires-preservation']);
  await inspection.query('ROLLBACK TO SAVEPOINT adoption_publication_date');
  await inspection.query('RELEASE SAVEPOINT adoption_publication_date');
  assert.deepEqual(await inspect(inspection, evidenceId), initial);

  await inspection.query(
    'UPDATE public._entries_v_blocks_heading SET text = $2 WHERE _parent_id = $1',
    [revision, 'Origem divergente'],
  );
  const structural = await inspect(inspection, evidenceId);
  assert.ok(structural.evidence !== null);
  assert.equal(structural.classification, 'blocked');
  assert.ok(structural.reasons.includes('snapshot-structure-divergence'));
  assert.equal(structural.evidence.matches, false);
  assert.equal(structural.evidence.baseDigest, initial.evidence.baseDigest);
  assert.notEqual(structural.evidence.snapshotDigest, initial.evidence.snapshotDigest);
  assert.equal((await inspection.query(
    'SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1',
    [evidenceId],
  )).rowCount, 0);
  await inspection.query('ROLLBACK');
  assert.equal((await inspect(inspection, evidenceId)).classification, 'not-found');
  console.log('OK: perfil de evidência de adoção, datas de origem, divergência estrutural e rollback sem marcador.');
}
