import assert from 'node:assert/strict';
import test from 'node:test';
import { indexDependencyLinks, indexDependencyDocuments, normalizeDependencyMedia } from './native-dependency-rows.mts';

const result = (...rows) => ({ rowCount: rows.length, rows });
const link = (id, logical_key, physical_key) => ({ id, logical_key, physical_key, document_id: '7' });
const a = link(1, 'categories:a', 'categories:7');
const b = link(2, 'media:b', 'media:7');

test('lotes de proveniência mantêm identidade reversa e rejeitam duplicidade', () => {
  const indexed = indexDependencyLinks(result(a, b), 2);
  assert.deepEqual(indexed.byLogical.get(a.logical_key), a);
  assert.equal(indexed.byLogical.get(a.logical_key), indexed.byPhysical.get(a.physical_key));
  assert.notEqual(indexed.byLogical.get(a.logical_key), a);
  for (const invalid of [result(a), result(a, a), result(a, { ...b, id: 1 }),
    result(a, { ...b, logical_key: a.logical_key }), result(a, { ...b, physical_key: a.physical_key }),
    result(a, null), result(a, { ...b, id: '2' }), { rowCount: 2, rows: [a] }]) {
    assert.equal(indexDependencyLinks(invalid, 2), null);
  }
  assert.equal(indexDependencyLinks(result(), 0).byLogical.size, 0);
});

test('lotes de documentos exigem IDs exatos independentemente da ordem SQL', () => {
  const rows = result({ id: 2, title: 'B' }, { id: 1, title: 'A' });
  assert.deepEqual(indexDependencyDocuments(rows, [1, 2]).get(1), { id: 1, title: 'A' });
  for (const invalid of [result({ id: 1 }, { id: 3 }), result({ id: 1 }, { id: 1 }),
    result({ id: 1 }, { id: '2' }), result({ id: 1 }, null), { rowCount: 2, rows: [{ id: 1 }] }]) {
    assert.equal(indexDependencyDocuments(invalid, [1, 2]), null);
  }
  assert.equal(indexDependencyDocuments(rows, [1, 1]), null);
  assert.equal(indexDependencyDocuments(result(), []).size, 0);
});

test('normalização de mídia mantém nulos e campos históricos sem mutação', () => {
  const row = { id: 7, filesize: '123', width: '40', height: '50', focalX: null, focalY: '50.125', sourcePath: 'origem' };
  assert.deepEqual(normalizeDependencyMedia(row), { ...row, filesize: 123, width: 40, height: 50, focalY: 50.125 });
  assert.equal(row.focalY, '50.125');
  assert.equal(normalizeDependencyMedia({ ...row, focalX: '0', focalY: '100.0' }).focalY, 100);
  for (const invalid of [null, { ...row, width: 40 }, { ...row, filesize: '9007199254740992' },
    { ...row, height: '1.5' }, ...['-1', '101', 'NaN', '1e1', '50\n', '', undefined, 50].map((focalX) => ({ ...row, focalX }))]) {
    assert.equal(normalizeDependencyMedia(invalid), null);
  }
});
