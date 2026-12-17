import assert from 'node:assert/strict';
import test from 'node:test';
import { createContentCollections } from '../cms-content/content-model-core.mts';
import { fingerprint } from './canonical-fingerprint.mts';
import { projectPersistedDocument } from './persisted-projection.mts';
import { verifyAdoptionImportEvidence } from './adoption-import-evidence.mjs';

const definitions = createContentCollections();
function fixture() {
  const reviewedRecord = {
    id: 'entries:reviewed-fixture', collection: 'entries',
    lookup: { field: 'slug', value: 'reviewed-fixture' },
    fields: { slug: 'reviewed-fixture', title: 'Origem', kind: 'post', sourceDate: '2020-01-01' },
    bindings: [], body: null, media: null,
    sourceFingerprint: fingerprint('source'), candidateFingerprint: fingerprint('candidate'),
  };
  const expectedDocument = {
    id: 10, owner: 7, ...reviewedRecord.fields, _status: 'draft',
  };
  const row = {
    id: 20, logicalKey: reviewedRecord.id, physicalKey: 'entries:10',
    contentCollection: 'entries', documentId: 10,
    operationFingerprint: fingerprint({
      domain: 'ntc-native-migration-v1', record: reviewedRecord, ownerId: 7,
    }),
    dataFingerprint: fingerprint(projectPersistedDocument('entries', expectedDocument, definitions).projectedData),
  };
  return { reviewedRecord, expectedDocument, documents: [structuredClone(expectedDocument)],
    logicalRows: [row], physicalRows: [structuredClone(row)], definitions };
}
const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
test('confronta origem revisada, documento real projetado e vínculo lógico/físico sem conceder adoção', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  assert.deepEqual(verifyAdoptionImportEvidence(input),
    { classification: 'import-evidence-matched', reason: null, authorized: false });
  assert.equal(JSON.stringify(input), before);
});
test('recusa ausência, duplicidade, vínculo reverso divergente e documento trocado', () => {
  for (const key of ['documents', 'logicalRows', 'physicalRows']) {
    const input = fixture();
    assert.deepEqual(verifyAdoptionImportEvidence({ ...input, [key]: [] }), denied('missing-or-ambiguous-evidence'));
    assert.deepEqual(verifyAdoptionImportEvidence({ ...input, [key]: [...input[key], ...input[key]] }), denied('missing-or-ambiguous-evidence'));
  }
  const input = fixture();
  input.physicalRows[0].id++;
  assert.deepEqual(verifyAdoptionImportEvidence(input), denied('reverse-provenance-divergence'));
  const wrong = fixture();
  wrong.documents[0].id++;
  assert.deepEqual(verifyAdoptionImportEvidence(wrong), denied('document-identity-divergence'));
});
test('recusa edição, proprietário alterado, publicação, data normalizada e rehash coordenado', () => {
  for (const change of [
    { title: 'Outro título' }, { owner: 8 }, { _status: 'published' }, { sourceDate: '2020-01-01T00:00:00Z' },
  ]) {
    const input = fixture();
    Object.assign(input.documents[0], change);
    assert.deepEqual(verifyAdoptionImportEvidence(input), denied('conflict-divergent'));
    const changedHash = fingerprint(projectPersistedDocument('entries', input.documents[0], definitions).projectedData);
    for (const row of [...input.logicalRows, ...input.physicalRows]) row.dataFingerprint = changedHash;
    assert.deepEqual(verifyAdoptionImportEvidence(input), denied('conflict-divergent'));
  }
  const input = fixture();
  input.reviewedRecord.candidateFingerprint = fingerprint('other candidate');
  assert.deepEqual(verifyAdoptionImportEvidence(input), denied('conflict-divergent'));
});
test('não aceita expectativa ausente, perfil inválido ou dados malformados', () => {
  assert.deepEqual(verifyAdoptionImportEvidence(), denied('invalid-reviewed-evidence'));
  const input = fixture();
  assert.deepEqual(verifyAdoptionImportEvidence({ ...input, expectedDocument: null }), denied('invalid-reviewed-evidence'));
  input.reviewedRecord.sourceFingerprint = 'invalid';
  assert.deepEqual(verifyAdoptionImportEvidence(input), denied('invalid-reviewed-evidence'));
});

test('recusa evidências não estruturadas e mantém ausência de autorização', () => {
  for (const value of [null, [], 1, 'invalid']) {
    assert.deepEqual(verifyAdoptionImportEvidence(value), denied('invalid-reviewed-evidence'));
  }
  for (const key of ['reviewedRecord', 'expectedDocument', 'documents', 'logicalRows', 'physicalRows', 'definitions']) {
    const input = fixture();
    assert.deepEqual(verifyAdoptionImportEvidence({ ...input, [key]: null }), denied('invalid-reviewed-evidence'));
  }
  for (const key of ['logicalRows', 'physicalRows']) {
    const input = fixture();
    assert.deepEqual(verifyAdoptionImportEvidence({ ...input, [key]: [null] }), denied('reverse-provenance-divergence'));
  }
});
