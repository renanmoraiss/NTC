import assert from 'node:assert/strict';
import test from 'node:test';
import { readHistoricalDocument } from './native-import-sql-reader.mts';
const limits = { blockLimit: 48, runLimit: 8, itemLimit: 8 };
const error = { message: 'Projeção histórica incompatível.' };
const raw = { id: 42, owner: 7, publicationDate: new Date('2020-01-02T03:04:05Z'), sourceDate: 'literal', _status: 'draft' };
function fixtures(version = false) {
  const id = (n) => version ? n : 'id' + n;
  const identity = (n) => ({ id: id(n), ...(version ? { _uuid: 'id' + n } : {}) });
  const block = (n, order, fields) => ({ ...identity(n), _order: order, _path: version ? 'version.body' : 'body', block_name: null, ...fields });
  return { entry: [raw], blocks_paragraph: [block(1, 2, { block_name: 'original' })],
    blocks_paragraph_runs: [{ ...identity(5), _parent_id: id(1), _order: 1, text: 'Ciência', format: 'plain', href: null }],
    blocks_heading: [block(2, 1, { text: 'Título', level: 'h2' })],
    blocks_list: [block(3, 3, { style: 'ordered' })],
    blocks_list_items: [{ ...identity(6), _parent_id: id(3), _order: 1 }],
    blocks_list_items_runs: [{ ...identity(7), _parent_id: id(6), _order: 1, text: 'Item', format: 'strong', href: null }],
    blocks_image: [block(4, 4, { media_id: 9, alt: 'Imagem', caption: null })],
    rels: [{ _order: 1, path: version ? 'version.categories' : 'categories', categories_id: 8 }] };
}
function client(data, version = false) {
  const calls = [];
  return { calls, async query(sql, params) {
    calls.push({ sql, params });
    const table = sql.match(/FROM public\.([^\s]+)/)?.[1];
    const prefix = version ? '_entries_v' : 'entries';
    assert.ok(table === prefix || table.startsWith(prefix + '_'));
    const key = table === prefix ? 'entry' : table.slice(prefix.length + 1);
    assert.ok(Object.hasOwn(data, key), key);
    const rows = structuredClone(data[key]);
    return { rowCount: rows.length, rows };
  } };
}
test('projeção SQL histórica preserva identidades, nulos, datas e quatro blocos', async () => {
  const base = client(fixtures());
  const snapshot = client(fixtures(true), true);
  const docs = await readHistoricalDocument(base, 42, null, limits);
  assert.deepEqual(await readHistoricalDocument(snapshot, 42, 7, limits), docs);
  assert.deepEqual(docs[0], { ...raw, publicationDate: raw.publicationDate.toISOString(), categories: [8], body: [
    { id: 'id2', blockType: 'heading', blockName: null, text: 'Título', level: 'h2' },
    { id: 'id1', blockType: 'paragraph', blockName: 'original', runs: [{ id: 'id5', text: 'Ciência', format: 'plain', href: null }] },
    { id: 'id3', blockType: 'list', blockName: null, style: 'ordered', items: [{ id: 'id6', runs: [{ id: 'id7', text: 'Item', format: 'strong', href: null }] }] },
    { id: 'id4', blockType: 'image', blockName: null, media: 9, alt: 'Imagem', caption: null },
  ] });
  assert.deepEqual(snapshot.calls[0].params, [7, 42]);
  assert.match(base.calls[5].sql, /ANY\(\$1::varchar\[\]\)/);
  assert.match(snapshot.calls[5].sql, /ANY\(\$1::integer\[\]\)/);
  assert.deepEqual(base.calls.slice(1).map(({ params }) => params.at(-1)), [4097, 4096, 4095, 4094, 4093, 4092, 4091, 4090]);
});
test('projeção SQL histórica bloqueia ordem, vínculo, identidade e orçamento inválidos', async () => {
  for (const mutate of [d => { d.entry[0] = { ...raw, id: 43 }; }, d => { d.blocks_heading[0]._order = 2; },
    d => { d.blocks_paragraph_runs[0]._parent_id = 'other'; }, d => { d.blocks_list_items[0].id = null; },
    d => { d.rels[0].path = 'other'; }, d => { d.blocks_heading = Array.from({ length: 4097 }, () => d.blocks_heading[0]); },
    d => { d.entry[0] = { ...raw, publicationDate: 'invalid' }; }, d => { d.blocks_image[0] = null; }]) {
    const data = fixtures(); mutate(data);
    await assert.rejects(readHistoricalDocument(client(data), 42, null, limits), error);
  }
  await assert.rejects(readHistoricalDocument(client(fixtures()), 42, null, { ...limits, blockLimit: 3 }), error);
});
test('projeção SQL histórica preserva ausência e propaga erro de consulta', async () => {
  assert.deepEqual(await readHistoricalDocument(client({ entry: [] }), 42, null, limits), []);
  const failure = new Error('synthetic-query-failure');
  await assert.rejects(readHistoricalDocument({ async query() { throw failure; } }, 42, null, limits), (actual) => actual === failure);
});
