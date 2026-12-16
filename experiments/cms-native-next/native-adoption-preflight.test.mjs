import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectAdoptionCandidate, revalidateAdoptionEvidence } from './native-adoption-preflight.mts';

const digest = 'a'.repeat(64);
const entry = { managed: null, _status: 'draft', owner_id: 1, slug: 'fixture', kind: 'page',
  title: 'Título', summary: null, cover_id: null, source_date: null, source_modified: null,
  publication_date: null, evidence_scalars: { sourceDate: null } };
const revision = { id: 7, latest: true, version__status: 'draft', same_scalars: true, evidence_scalars: entry.evidence_scalars };
const pin = { id: 42, revision: 7, profile: 'ntc-adoption-jsonb-v1', digest };
const result = (...rows) => ({ rowCount: rows.length, rows });
function client({ entries = [entry], versions = [revision], snapshot = true, hash = digest } = {}) {
  const calls = [];
  return { calls, async query(sql, values) {
    calls.push({ sql, values });
    if (sql.includes("current_setting('transaction_isolation')")) return result({ isolation: 'repeatable read', read_only: snapshot ? 'on' : 'off' });
    if (sql.includes('LEFT JOIN ntc_security.draft_heads')) return result(...entries);
    if (sql.includes('FROM public._entries_v v JOIN')) return result(...versions);
    if (sql.includes('sha256(convert_to')) return result({ digest: hash });
    if (/FROM public\.(?:entries|_entries_v)_(?:blocks_|rels)/.test(sql)) return result();
    assert.fail('consulta inesperada: ' + sql);
  } };
}
const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
test('diagnóstico tipado mantém candidato, digest e revalidação sem autorização', async () => {
  const db = client();
  assert.deepEqual(await inspectAdoptionCandidate(db, 42), {
    id: 42, revision: 7, classification: 'structural-candidate', reasons: [],
    evidence: { profile: pin.profile, baseDigest: digest, snapshotDigest: digest, matches: true }, authorized: false,
  });
  assert.deepEqual(await revalidateAdoptionEvidence(client(), pin), { classification: 'matched', reason: null, authorized: false });
  assert.deepEqual(await revalidateAdoptionEvidence(client(), { ...pin, revision: 8 }), denied('stale-evidence'));
  assert.deepEqual(await revalidateAdoptionEvidence(client({ hash: 'b'.repeat(64) }), pin), denied('stale-evidence'));
});
test('diagnóstico tipado bloqueia registros e revisões inválidos sem autorizar', async () => {
  for (const [options, classification, reason] of [
    [{ entries: [] }, 'not-found', 'entry-missing'],
    [{ entries: [{ ...entry, managed: 42 }] }, 'managed', 'existing-editorial-head'],
    [{ entries: [null] }, 'blocked', 'scalar-contract'],
    [{ entries: [{ ...entry, source_date: 'historical' }] }, 'blocked', 'source-metadata-requires-preservation'],
    [{ versions: [] }, 'blocked', 'snapshot-missing'],
    [{ versions: [revision, revision] }, 'blocked', 'multiple-versions-require-review'],
    [{ versions: [{ ...revision, id: '7' }] }, 'blocked', 'snapshot-state'],
    [{ versions: [{ ...revision, same_scalars: 'true' }] }, 'blocked', 'snapshot-scalar-divergence'],
  ]) {
    const observed = await inspectAdoptionCandidate(client(options), 42);
    assert.equal(observed.classification, classification);
    assert.ok(observed.reasons.includes(reason));
    assert.equal(observed.authorized, false);
  }
});
test('diagnóstico tipado preserva bloqueios antes de consultas adicionais', async () => {
  const invalid = client();
  await assert.rejects(inspectAdoptionCandidate(invalid, '42'), { message: 'Identificador de inspeção inválido.' });
  assert.deepEqual(await revalidateAdoptionEvidence(invalid, { ...pin, authorized: true }), denied('invalid-pin'));
  assert.equal(invalid.calls.length, 0);
  const writable = client({ snapshot: false });
  assert.deepEqual(await revalidateAdoptionEvidence(writable, pin), denied('consistent-read-required'));
  assert.equal(writable.calls.length, 1);
  assert.deepEqual(await revalidateAdoptionEvidence(client({ versions: [] }), pin), denied('candidate-blocked'));
});
