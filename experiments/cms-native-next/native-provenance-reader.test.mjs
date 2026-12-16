import assert from 'node:assert/strict';
import test from 'node:test';
import { readAdoptionProvenanceRows } from './native-provenance-reader.mts';

const key = 'entries:fixture';
const row = {
  id: 9, logicalKey: key, physicalKey: 'entries:42', contentCollection: 'entries',
  documentId: '42', operationFingerprint: 'a'.repeat(64), dataFingerprint: 'b'.repeat(64),
};
const result = (...rows) => ({ rowCount: rows.length, rows });
const settings = result({ isolation: 'repeatable read', read_only: 'on' });
const schema = result({ present: true });
const blocked = (reason) => ({ classification: 'blocked', reason, authorized: false });
function client(...answers) {
  const calls = [];
  return { calls, async query(sql, values) {
    calls.push({ sql, values });
    assert.ok(answers.length, 'consulta inesperada');
    return answers.shift();
  } };
}

test('leitor de proveniência conserva consultas parametrizadas e retorna linhas normalizadas sem autorização', async () => {
  const db = client(settings, schema, result(row), result({ ...row }));
  const observed = await readAdoptionProvenanceRows(db, key, 42);
  const expected = { ...row, documentId: 42 };
  assert.deepEqual(observed, { classification: 'rows-matched', logicalRows: [expected], physicalRows: [expected], authorized: false });
  assert.equal(db.calls.length, 4);
  assert.match(db.calls[2].sql, /WHERE logical_key = \$1 ORDER BY id LIMIT 2/);
  assert.match(db.calls[3].sql, /WHERE physical_key = \$1 ORDER BY id LIMIT 2/);
  assert.deepEqual(db.calls[2].values, [key]);
  assert.deepEqual(db.calls[3].values, ['entries:42']);
  assert.equal(row.documentId, '42');
});

test('leitor de proveniência exige identidade e snapshot somente leitura antes de consultar registros', async () => {
  const invalid = client();
  for (const [logical, id] of [[key, '42'], [key, 0], [key, 2147483648], ['entries:', 42], ['entries:\u0000', 42]]) {
    assert.deepEqual(await readAdoptionProvenanceRows(invalid, logical, id), blocked('invalid-identity'));
  }
  assert.equal(invalid.calls.length, 0);
  for (const setting of [result(null), result({ isolation: 'read committed', read_only: 'on' }), result({ isolation: 'serializable', read_only: 'off' })]) {
    const db = client(setting);
    assert.deepEqual(await readAdoptionProvenanceRows(db, key, 42), blocked('consistent-read-required'));
    assert.equal(db.calls.length, 1);
  }
  const missing = client(settings, result({ present: false }));
  assert.deepEqual(await readAdoptionProvenanceRows(missing, key, 42), blocked('provenance-schema-missing'));
  assert.equal(missing.calls.length, 2);
  const serializable = client(result({ isolation: 'serializable', read_only: 'on' }), schema, result(row), result(row));
  assert.equal((await readAdoptionProvenanceRows(serializable, key, 42)).classification, 'rows-matched');
});

test('leitor de proveniência rejeita ambiguidade, linhas malformadas e divergência reversa', async () => {
  for (const [logical, physical, reason] of [
    [result(), result(row), 'missing-or-ambiguous-evidence'],
    [result(row, row), result(row), 'missing-or-ambiguous-evidence'],
    [result(null), result(row), 'invalid-provenance-row'],
    [result({ ...row, documentId: '42.0' }), result(row), 'invalid-provenance-row'],
    [result({ ...row, documentId: '2147483648' }), result(row), 'invalid-provenance-row'],
    [result({ ...row, operationFingerprint: 'invalid' }), result(row), 'invalid-provenance-row'],
    [result(row), result({ ...row, physicalKey: 'entries:43' }), 'reverse-provenance-divergence'],
    [result(row), result({ ...row, dataFingerprint: 'c'.repeat(64) }), 'reverse-provenance-divergence'],
  ]) {
    const db = client(settings, schema, logical, physical);
    assert.deepEqual(await readAdoptionProvenanceRows(db, key, 42), blocked(reason));
  }
});
