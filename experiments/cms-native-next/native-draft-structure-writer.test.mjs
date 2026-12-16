import assert from 'node:assert/strict';
import test from 'node:test';
import { currentDraftStructure, writeDraftStructure } from './native-draft-structure-writer.mts';

const structure = {
  body: [
    { blockType: 'heading', text: 'Título', level: 'h2' },
    { blockType: 'paragraph', runs: [{ text: 'Ciência', format: 'plain', href: '' }] },
    { blockType: 'list', style: 'ordered', items: [{ runs: [{ text: 'Item', format: 'strong', href: '/contato/' }] }] },
    { blockType: 'image', media: 5, alt: 'Imagem', caption: '' },
  ], categories: [9, 2],
};
const error = { message: 'Estrutura editorial incompatível.' };
function client({ corruptInsert = false, corruptRead = false } = {}) {
  const calls = [];
  const tables = new Map();
  let serial = 100;
  return { calls, tables, async query(sql, params) {
    calls.push({ sql, params });
    const table = sql.match(/(?:INTO|FROM) public\.([^\s(]+)/)?.[1];
    assert.ok(table, sql);
    if (!tables.has(table)) tables.set(table, []);
    const rows = tables.get(table);
    if (sql.startsWith('DELETE')) {
      assert.ok(table.startsWith('entries_'));
      return { rowCount: 0, rows: [] };
    }
    if (sql.startsWith('INSERT')) {
      const columns = [...sql.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
      const row = Object.fromEntries(columns.map((key, index) => [key, params[index]]));
      row.id ??= ++serial;
      if (row._path) row.block_name = null;
      if (row.order !== undefined) row._order = row.order;
      rows.push(row);
      return { rowCount: 1, rows: [{ id: corruptInsert ? null : row.id }] };
    }
    assert.ok(sql.startsWith('SELECT'), sql);
    const selected = rows.filter((row) => (row._parent_id ?? row.parent_id) === params[0])
      .sort((a, b) => a._order - b._order).slice(0, params[1]);
    const projected = structuredClone(selected);
    if (corruptRead && table === '_entries_v_blocks_heading' && projected.length) projected[0].text = 'Divergente';
    return { rowCount: projected.length, rows: projected };
  } };
}

test('gravação editorial tipada mantém pares, ordem, parâmetros e releitura integral', async () => {
  const db = client();
  await writeDraftStructure(db, 42, 7, structure);
  assert.equal(db.calls.filter(({ sql }) => sql.startsWith('DELETE')).length, 5);
  for (const { sql, params } of db.calls.filter(({ sql }) => sql.startsWith('DELETE'))) {
    assert.match(sql, /^DELETE FROM public\.entries_/);
    assert.deepEqual(params, [42]);
  }
  for (const [table, rows] of db.tables) {
    if (!table.startsWith('entries_blocks_')) continue;
    const versions = db.tables.get('_entries_v_' + table.slice('entries_'.length));
    assert.deepEqual(rows.map(({ id }) => id), versions.map(({ _uuid }) => _uuid));
    assert.ok(rows.every(({ id }) => /^[a-f0-9]{24}$/.test(id)));
  }
  assert.deepEqual(db.tables.get('entries_rels').map(({ categories_id }) => categories_id), [9, 2]);
  assert.deepEqual(db.tables.get('_entries_v_rels').map(({ path }) => path), ['version.categories', 'version.categories']);
  assert.deepEqual(await currentDraftStructure(db, 42, 7), structure);
});

test('gravação editorial recusa entrada inválida antes de SQL e retorno inválido sem prosseguir', async () => {
  const db = client();
  for (const args of [[0, 7, structure], [42, '7', structure], [42, 7, { body: [], categories: [1, 1] }]]) {
    await assert.rejects(writeDraftStructure(db, ...args), error);
  }
  assert.equal(db.calls.length, 0);
  const corrupt = client({ corruptInsert: true });
  await assert.rejects(writeDraftStructure(corrupt, 42, 7, structure), error);
  assert.equal(corrupt.calls.filter(({ sql }) => sql.startsWith('INSERT')).length, 1);
});

test('gravação editorial detecta divergência de releitura e propaga falha SQL', async () => {
  const db = client({ corruptRead: true });
  await assert.rejects(writeDraftStructure(db, 42, 7, structure), error);
  await assert.rejects(currentDraftStructure(db, 42, 7), error);
  const failure = new Error('synthetic-query-failure');
  await assert.rejects(writeDraftStructure({ async query() { throw failure; } }, 42, 7, structure), (actual) => actual === failure);
});
