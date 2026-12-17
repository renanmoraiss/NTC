import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { relationOperationFingerprint, resolveReviewedRelations } from './relation-resolution-core.mts';

const cat = 'categories:fixture';
const media = 'media:fixture';
const entry = 'entries:fixture';
function fixture() {
  const operation = (id, collection, fields, lookup, extra = {}) => ({ id, collection, fields, lookup, dependencies: [], bindings: [], body: null, media: null, ...extra });
  const operations = [
    operation(cat, 'categories', { title: 'Category', slug: 'fixture' }, { field: 'slug', value: 'fixture' }),
    operation(media, 'media', { rights: 'unverified' }, { field: 'filename', value: 'fixture.png' }, { media: { bytes: 20, mime: 'image/png' } }),
    operation(entry, 'entries', { title: 'Entry' }, { field: 'slug', value: 'entry' }, { dependencies: [cat, media], bindings: [{ field: 'categories', many: true, targets: [cat] }, { field: 'cover', many: false, targets: [media] }], body: [{ index: 0, mediaTarget: null }, { index: 1, mediaTarget: media }] }),
  ];
  const batch = { batchFingerprint: fingerprint(operations), operations };
  const make = (target, data, id, rowId) => {
    const row = { id: rowId, logicalKey: target.id, physicalKey: `${target.collection}:${id}`, contentCollection: target.collection, documentId: id, operationFingerprint: relationOperationFingerprint(batch, target), dataFingerprint: fingerprint(data) };
    return { logicalKey: target.id, expectedData: data, documents: [{ ...structuredClone(data), id, _status: 'draft' }], forwardRows: [row], reverseRows: [structuredClone(row)] };
  };
  const evidence = [make(operations[0], { owner: 1, title: 'Category', slug: 'fixture' }, 7, 100), make(operations[1], { owner: 1, rights: 'unverified', filename: 'fixture.png', filesize: 20, mimeType: 'image/png' }, 7, 101)];
  const calls = [];
  // Synthetic trusted services: integration with actual compiler and projector is tested separately.
  const services = {
    project(collection, { id, _status, ...projectedData }) {
      calls.push(['project', collection]);
      return { id, status: _status, lookupValue: projectedData.slug ?? projectedData.filename, projectedData };
    },
    classify(expected, [doc], [row]) {
      calls.push(['classify', expected.id]);
      return doc.status === 'draft' && doc.lookupValue === expected.lookup.value && fingerprint(doc.projectedData) === expected.dataFingerprint && row.documentId === doc.id && row.id === expected.id && row.collection === expected.collection && row.operationFingerprint === expected.operationFingerprint && row.dataFingerprint === expected.dataFingerprint ? 'same-candidate' : 'conflict-divergent';
    },
  };
  return { batch, evidence, services, calls };
}
const run = (f, id = entry) => resolveReviewedRelations(f.batch, id, f.evidence, f.services);
const denied = /Invalid relation resolution evidence/;

test('preserva domínio de fingerprint, ordem dos vínculos e IDs por coleção', () => {
  const f = fixture();
  const before = structuredClone({ batch: f.batch, evidence: f.evidence });
  assert.equal(relationOperationFingerprint(f.batch, f.batch.operations[0]), fingerprint({ domain: 'ntc-cms-relation-review-v1', batchFingerprint: f.batch.batchFingerprint, operation: f.batch.operations[0] }));
  const result = run(f);
  assert.deepEqual(result, { operationId: entry, batchFingerprint: f.batch.batchFingerprint, readyForImport: false, authorized: 0, state: 'relations-resolved-for-review', missing: [], bindings: [{ field: 'categories', many: true, targets: [{ logicalKey: cat, documentId: 7 }] }, { field: 'cover', many: false, targets: [{ logicalKey: media, documentId: 7 }] }], nestedMedia: [{ index: 1, logicalKey: media, documentId: 7 }] });
  assert.deepEqual({ batch: f.batch, evidence: f.evidence }, before);
  assert.deepEqual(f.calls, [['project', 'categories'], ['classify', cat], ['project', 'media'], ['classify', media]]);
});

test('evidência incompleta não revela vínculos parciais', () => {
  const f = fixture(); f.evidence.pop();
  const result = run(f);
  assert.deepEqual(result.missing, [media]);
  assert.equal(result.state, 'blocked-missing-evidence');
  assert.deepEqual(result.bindings, []);
  assert.deepEqual(result.nestedMedia, []);
  assert.equal(result.authorized, 0);
  f.evidence = [];
  assert.equal(run(f, cat).state, 'relations-resolved-for-review');
});

test('rejeita duplicidade, substituição reversa e reutilização da linha', () => {
  for (const change of [f => f.evidence.push(f.evidence[0]), f => { f.evidence[0].reverseRows[0].physicalKey = 'categories:8'; }, f => { f.evidence[1].forwardRows[0].id = 100; f.evidence[1].reverseRows[0].id = 100; }, f => { f.evidence[0].forwardRows[0].dataFingerprint = 'b'.repeat(64); }]) {
    const f = fixture(); change(f); assert.throws(() => run(f), denied);
  }
});

test('rejeita evidências malformadas e listas ambíguas antes da classificação', () => {
  for (const change of [f => { f.evidence[0] = Object.assign([], f.evidence[0]); }, f => { f.evidence[0].expectedData = []; }, f => { f.evidence[0].documents = []; }, f => { f.evidence[0].reverseRows.push(f.evidence[0].reverseRows[0]); }, f => { f.evidence[0].forwardRows = [null]; }]) {
    const f = fixture(); change(f); assert.throws(() => run(f), denied); assert.deepEqual(f.calls, []);
  }
});

test('projeção divergente, mídia incorreta e ID físico inválido não produzem resultado', () => {
  for (const change of [f => { f.evidence[0].documents[0].title = 'Changed'; }, f => { f.evidence[0].documents[0]._status = 'published'; }, f => { f.evidence[1].expectedData.filesize = 21; }, f => { f.evidence[1].expectedData.mimeType = 'image/jpeg'; }, f => { f.evidence[0].documents[0].id = '7'; }, f => { f.evidence[0].expectedData.title = 'Wrong'; }]) {
    const f = fixture(); change(f); assert.throws(() => run(f), denied);
  }
});

test('lote duplicado ou vínculo fora das dependências não vaza ID indefinido', () => {
  const f = fixture(); f.batch.operations.push(f.batch.operations[0]);
  assert.throws(() => run(f), denied);
  const g = fixture(); g.batch.operations[2].bindings[0].targets.push('categories:unknown');
  assert.throws(() => run(g), denied);
  const h = fixture(); h.batch.operations[2].body[1].mediaTarget = 'media:unknown';
  assert.throws(() => run(h), denied);
});
