import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { inspectHistoricalDependencies } from './native-adoption-provenance-core.mts';

const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const blocked = reason => ({ classification: 'blocked', reason, authorized: false });
const digest = 'a'.repeat(64);
function fixture(withMedia = false) {
  const category = { id: 8, owner: 7, _status: 'draft', slug: 'historical', title: 'Categoria' };
  const record = { id: 'categories:history', collection: 'categories', sourceFingerprint: digest, candidateFingerprint: digest };
  const input = {
    reviewedRecord: { id: 'entries:history', collection: 'entries', fields: { title: 'Origem' }, body: null,
      bindings: [{ field: 'categories', many: true, targets: [record.id] }] },
    expectedDocument: { title: 'Origem', id: 42, owner: 7, _status: 'draft', categories: [8] },
    dependencies: [{ reviewedRecord: record, expectedDocument: category }],
  };
  const link = { id: 19, logical_key: record.id, physical_key: 'categories:8', collection: 'categories', document_id: '8',
    operation_fingerprint: fingerprint({ domain: 'ntc-native-migration-v1', record, ownerId: 7 }), data_fingerprint: fingerprint(category) };
  const entryLink = { id: 18, logicalKey: 'entries:history', physicalKey: 'entries:42', contentCollection: 'entries',
    documentId: '42', operationFingerprint: digest, dataFingerprint: digest };
  const media = { id: 9, owner: 7, _status: 'draft', filesize: 512, width: 32, height: 16, focalX: 50.5, focalY: null };
  const mediaRecord = { id: 'media:history', collection: 'media', sourceFingerprint: digest, candidateFingerprint: digest };
  const mediaLink = { id: 20, logical_key: mediaRecord.id, physical_key: 'media:9', collection: 'media', document_id: '9',
    operation_fingerprint: fingerprint({ domain: 'ntc-native-migration-v1', record: mediaRecord, ownerId: 7 }), data_fingerprint: fingerprint(media) };
  if (withMedia) {
    input.reviewedRecord.bindings.push({ field: 'cover', many: false, targets: [mediaRecord.id] });
    input.expectedDocument.cover = 9;
    input.dependencies.push({ reviewedRecord: mediaRecord, expectedDocument: media });
  }
  const state = { consistent: true, owner: true, link, category, entryLink, categoryPresent: true,
    physicalEntryLink: entryLink, mediaLink, media: { ...media, filesize: '512', width: '32', height: '16', focalX: '50.5' } };
  const calls = [];
  const client = { async query(sql, values) {
    let rows;
    if (sql.includes('current_setting')) { calls.push('snapshot'); rows = [{ isolation: state.consistent ? 'repeatable read' : 'read committed', read_only: 'on' }]; }
    else if (sql.includes('to_regclass')) { calls.push('schema'); rows = [{ present: true }]; }
    else if (sql.includes('WHERE logical_key = $1')) { calls.push('logical'); assert.deepEqual(values, ['entries:history']); rows = [state.entryLink]; }
    else if (sql.includes('WHERE physical_key = $1')) { calls.push('physical'); assert.deepEqual(values, ['entries:42']); rows = [state.physicalEntryLink]; }
    else if (sql.includes('FROM public.users')) { calls.push('owner'); assert.deepEqual(values, [7]); rows = state.owner ? [{ id: 7 }] : []; }
    else if (sql.includes('logical_key = ANY')) { calls.push('links'); assert.deepEqual(values, withMedia ? [['categories:history', 'media:history'], ['categories:8', 'media:9'], 3] : [['categories:history'], ['categories:8'], 2]); rows = withMedia ? [state.link, state.mediaLink] : [state.link]; }
    else if (sql.includes('FROM public.categories')) { calls.push('categories'); assert.deepEqual(values, [[8]]); rows = state.categoryPresent ? [state.category] : []; }
    else if (sql.includes('FROM public.media')) { calls.push('media'); assert.deepEqual(values, withMedia ? [[9]] : [[]]); rows = withMedia ? [state.media] : []; }
    else assert.fail('Unexpected SQL: ' + sql);
    return { rowCount: rows.length, rows };
  } };
  const services = {
    project: (_collection, doc) => ({ projectedData: doc }), fingerprint,
    async readImportedEntry(instance, id) { assert.equal(instance, client); assert.equal(id, 42); calls.push('read'); return [input.expectedDocument]; },
    verifyAdoptionImportEvidence(evidence) { calls.push('verify'); assert.equal(evidence.reviewedRecord, input.reviewedRecord); assert.equal(evidence.logicalRows[0].documentId, 42); return { classification: 'import-evidence-matched', reason: null, authorized: false }; },
    async inspectImportedRevisionPair(instance, id) { assert.equal(instance, client); assert.equal(id, 42); calls.push('pair'); return { classification: 'revision-pair-matched', revision: 12, authorized: false }; },
  };
  return { input, state, calls, services, run: () => inspectHistoricalDependencies(client, input, services) };
}

test('evidência correspondente conserva ordem das verificações e não autoriza adoção', async () => {
  const f = fixture();
  assert.deepEqual(await f.run(), { classification: 'dependency-evidence-matched', revision: 12, authorized: false });
  assert.deepEqual(f.calls, ['snapshot', 'schema', 'logical', 'physical', 'read', 'verify', 'pair', 'owner', 'links', 'categories', 'media']);
});
test('expectativa inválida ou snapshot inadequado bloqueia antes das dependências', async () => {
  const f = fixture(); f.input.expectedDocument.owner = 0;
  assert.deepEqual(await f.run(), blocked('invalid-dependency-expectation'));
  assert.deepEqual(f.calls, []);
  const g = fixture(); g.state.consistent = false;
  assert.deepEqual(await g.run(), blocked('consistent-read-required'));
  assert.deepEqual(g.calls, ['snapshot']);
});
test('evidência da entrada, revisão e proprietário bloqueiam consultas de dependências', async () => {
  const a = fixture(); a.services.verifyAdoptionImportEvidence = () => blocked('conflict-divergent');
  assert.deepEqual(await a.run(), blocked('conflict-divergent')); assert.ok(!a.calls.includes('owner'));
  const b = fixture(); b.services.inspectImportedRevisionPair = async () => blocked('snapshot-state');
  assert.deepEqual(await b.run(), blocked('snapshot-state')); assert.ok(!b.calls.includes('owner'));
  const c = fixture(); c.state.owner = false;
  assert.deepEqual(await c.run(), blocked('owner-unavailable')); assert.ok(!c.calls.includes('links'));
});
test('vínculos físicos e fingerprints de operação divergentes não são aceitos', async () => {
  for (const patch of [{ physical_key: 'categories:9' }, { document_id: '9' }, { operation_fingerprint: digest }]) {
    const f = fixture(); f.state.link = { ...f.state.link, ...patch };
    assert.deepEqual(await f.run(), blocked('dependency-provenance-divergence'));
  }
});
test('ausência ou divergência semântica e de fingerprint de dados bloqueiam', async () => {
  const a = fixture(); a.state.categoryPresent = false;
  assert.deepEqual(await a.run(), blocked('dependency-document-missing'));
  const b = fixture(); b.state.category = { ...b.state.category, title: 'Divergente' };
  assert.deepEqual(await b.run(), blocked('dependency-document-divergence'));
  const c = fixture(); c.state.link = { ...c.state.link, data_fingerprint: digest };
  assert.deepEqual(await c.run(), blocked('dependency-document-divergence'));
});

test('dependências de categoria e mídia preservam evidência e normalizam valores SQL', async () => {
  const f = fixture(true);
  assert.deepEqual(await f.run(), { classification: 'dependency-evidence-matched', revision: 12, authorized: false });
  assert.deepEqual(f.calls.slice(-3), ['links', 'categories', 'media']);
});
test('mídia com valor numérico inválido ou conteúdo divergente não produz evidência', async () => {
  for (const patch of [{ filesize: '0' }, { width: '32.5' }, { height: 16 }, { focalX: '101' }, { focalY: '-1' }, { width: '33' }]) {
    const f = fixture(true); f.state.media = { ...f.state.media, ...patch };
    assert.deepEqual(await f.run(), blocked('dependency-document-divergence'));
  }
});
test('divergência reversa da entrada interrompe leitura sem consultar dependências', async () => {
  const f = fixture(true); f.state.physicalEntryLink = { ...f.state.entryLink, dataFingerprint: 'b'.repeat(64) };
  assert.deepEqual(await f.run(), blocked('reverse-provenance-divergence'));
  assert.deepEqual(f.calls, ['snapshot', 'schema', 'logical', 'physical']);
});
