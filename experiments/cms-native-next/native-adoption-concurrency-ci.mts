import assert from 'node:assert/strict';
import { readAdoptionFixtureId } from './native-adoption-inspection-ci.mts';
import type { inspectAdoptionCandidate, revalidateAdoptionEvidence } from './native-adoption-preflight.mts';
import type { writeDraftStructure } from './native-draft-structure-writer.mts';

type FixtureClient = {
  query(sql: string, values?: (string | number | number[])[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
type WriterClient = FixtureClient & { release(): void };
type Ports = {
  connect(): Promise<WriterClient>;
  inspect: typeof inspectAdoptionCandidate;
  revalidate: typeof revalidateAdoptionEvidence;
  writeStructure: typeof writeDraftStructure;
};

// The caller owns the inspection connection and its final rollback.
export async function proveAdoptionConcurrency(
  inspection: FixtureClient,
  owner: number,
  { connect, inspect, revalidate, writeStructure }: Ports,
): Promise<void> {
  // Novo par sintético, temporariamente confirmado para permitir que
  // duas conexões reais observem snapshots distintos. Limpeza por ID exato.
  let pinnedId: number | undefined;
  let pinnedRevision: number | undefined;
  try {
    await inspection.query('BEGIN');
    const inserted = await inspection.query(
      `INSERT INTO public.entries (owner_id, slug, title, kind, summary, _status)
      VALUES ($1, 'native-adoption-pin-ci', 'Revisão inspecionada', 'page', '', 'draft')
      RETURNING id`, [owner],
    );
    assert.equal(inserted.rowCount, 1);
    pinnedId = readAdoptionFixtureId(inserted.rows[0]);
    const pinnedVersion = await inspection.query(
      `INSERT INTO public._entries_v (
        parent_id, version_owner_id, version_slug, version_title, version_kind,
        version_summary, version_created_at, version_updated_at, version__status, latest
      ) SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
        summary, created_at, updated_at, 'draft', true FROM public.entries
        WHERE id = $1 RETURNING id`, [pinnedId],
    );
    assert.equal(pinnedVersion.rowCount, 1);
    pinnedRevision = readAdoptionFixtureId(pinnedVersion.rows[0]);
    await writeStructure(inspection, pinnedId, pinnedRevision, {
      body: [{ blockType: 'heading', text: 'Versão analisada', level: 'h2' }],
      categories: [],
    });
    await inspection.query('COMMIT');

    await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const inspected = await inspect(inspection, pinnedId);
    assert.equal(inspected.classification, 'structural-candidate');
    assert.ok(inspected.evidence !== null);
    const pin = {
      id: pinnedId, revision: pinnedRevision,
      profile: inspected.evidence.profile, digest: inspected.evidence.baseDigest,
    };
    const matched = { classification: 'matched', reason: null, authorized: false };
    const denied = (reason: string) => ({ classification: 'blocked', reason, authorized: false });
    assert.deepEqual(await revalidate(inspection, pin), matched);
    for (const invalid of [
      { ...pin, authorized: true },
      { ...pin, revision: 0 },
      { ...pin, digest: 'invalid' },
      { ...pin, profile: 'ntc-publication-jsonb-v1' },
    ]) assert.deepEqual(await revalidate(inspection, invalid), denied('invalid-pin'));
    assert.deepEqual(await revalidate(inspection, { ...pin, revision: pinnedRevision + 1 }), denied('stale-evidence'));
    assert.deepEqual(await revalidate(inspection, { ...pin, digest: '0'.repeat(64) }), denied('stale-evidence'));

    // Alterar ambos os lados mantém a igualdade estrutural, mas invalida
    // a evidência anterior. A conexão de leitura conserva seu snapshot.
    const writer = await connect();
    try {
      await writer.query('BEGIN');
      assert.equal((await writer.query(
        "UPDATE public.entries SET title = 'Revisão alterada' WHERE id = $1", [pinnedId],
      )).rowCount, 1);
      assert.equal((await writer.query(
        "UPDATE public._entries_v SET version_title = 'Revisão alterada' WHERE id = $1", [pinnedRevision],
      )).rowCount, 1);
      await writer.query('COMMIT');
    } finally {
      try {
        await writer.query('ROLLBACK');
      } finally {
        writer.release();
      }
    }
    assert.deepEqual(await revalidate(inspection, pin), matched);
    await inspection.query('COMMIT');
    assert.deepEqual(await revalidate(inspection, pin), denied('consistent-read-required'));
    await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(await revalidate(inspection, pin), denied('stale-evidence'));
    const current = await inspect(inspection, pinnedId);
    assert.equal(current.classification, 'structural-candidate');
    assert.ok(current.evidence !== null);
    assert.notEqual(current.evidence.baseDigest, pin.digest);
    assert.deepEqual(await revalidate(inspection, {
      ...pin, digest: current.evidence.baseDigest,
    }), matched);
    assert.equal((await inspection.query(
      'SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1', [pinnedId],
    )).rowCount, 0);
    await inspection.query('COMMIT');
    console.log('OK: evidência vinculada à revisão, duas conexões reais, snapshot consistente e recusa de evidência obsoleta.');
  } finally {
    await inspection.query('ROLLBACK');
    if (pinnedId) {
      // FK de versões usa SET NULL, não CASCADE: remover explicitamente
      // a versão da fixture antes da entrada. Nunca varrer versões órfãs.
      await inspection.query('BEGIN');
      if (pinnedRevision) {
        await inspection.query(
          'DELETE FROM public._entries_v WHERE id = $1 AND parent_id = $2',
          [pinnedRevision, pinnedId],
        );
        assert.equal((await inspection.query(
          'SELECT id FROM public._entries_v WHERE id = $1', [pinnedRevision],
        )).rowCount, 0);
      }
      assert.equal((await inspection.query(
        'SELECT id FROM public._entries_v WHERE parent_id = $1', [pinnedId],
      )).rowCount, 0);
      await inspection.query('DELETE FROM public.entries WHERE id = $1 AND slug = $2',
        [pinnedId, 'native-adoption-pin-ci']);
      assert.equal((await inspection.query(
        'SELECT id FROM public.entries WHERE id = $1', [pinnedId],
      )).rowCount, 0);
      await inspection.query('COMMIT');
    }
  }
}
