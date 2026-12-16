import assert from 'node:assert/strict';
import test from 'node:test';
import { readDraftStructure } from './native-draft-structure-reader.mts';

const block = (order, fields) => ({ _order: order, _path: 'body', block_name: null, ...fields });
const fixtures = (version = false) => ({
  blocks_paragraph: [block(2, { id: version ? 10 : 'para' })],
  blocks_paragraph_runs: [{ _order: 1, text: 'Ciência', format: 'plain', href: null }],
  blocks_heading: [block(1, { text: 'Título', level: 'h2' })],
  blocks_list: [block(3, { id: version ? 11 : 'list', style: 'ordered' })],
  blocks_list_items: [{ _order: 1, id: version ? 12 : 'item' }],
  blocks_list_items_runs: [{ _order: 1, text: 'Item', format: 'strong', href: '/contato/' }],
  blocks_image: [block(4, { media_id: 5, alt: 'Imagem', caption: null })],
  rels: [{ _order: 1, path: version ? 'version.categories' : 'categories', categories_id: 9 }],
});
const expected = {
  body: [
    { blockType: 'heading', text: 'Título', level: 'h2' },
    { blockType: 'paragraph', runs: [{ text: 'Ciência', format: 'plain', href: '' }] },
    { blockType: 'list', style: 'ordered', items: [{ runs: [{ text: 'Item', format: 'strong', href: '/contato/' }] }] },
    { blockType: 'image', media: 5, alt: 'Imagem', caption: '' },
  ], categories: [9],
};
function client(data, version = false) {
  const calls = [];
  return { calls, async query(sql, params) {
    calls.push({ sql, params });
    const prefix = version ? '_entries_v_' : 'entries_';
    const match = sql.match(/FROM public\.([^\s]+)/);
    assert.ok(match && match[1].startsWith(prefix));
    const key = match[1].slice(prefix.length);
    assert.ok(Object.hasOwn(data, key), key);
    const rows = structuredClone(data[key]);
    if (version) for (const row of rows) if (row && row._path === 'body') row._path = 'version.body';
    return { rows };
  } };
}

test('leitura editorial tipada preserva os quatro blocos, ordem, caminhos e nulos', async () => {
  for (const version of [false, true]) {
    const db = client(fixtures(version), version);
    assert.deepEqual(await readDraftStructure(db, 42, version), expected);
    assert.equal(db.calls.length, 8);
    assert.deepEqual(db.calls.map(({ params }) => params), [
      [42, 49], [version ? 10 : 'para', 9], [42, 49], [42, 49],
      [version ? 11 : 'list', 9], [version ? 12 : 'item', 9], [42, 49], [42, 13],
    ]);
    for (const { sql } of db.calls) assert.match(sql, /\$1[\s\S]*LIMIT \$2/);
  }
});

test('leitura editorial recusa linhas, ordem, caminhos, IDs e estrutura inválidos', async () => {
  const variants = [
    (d) => { d.blocks_heading[0] = null; },
    (d) => { d.blocks_heading[0]._order = '1'; },
    (d) => { d.blocks_heading[0]._order = 2; },
    (d) => { d.blocks_heading[0]._path = 'other'; },
    (d) => { d.blocks_heading[0].block_name = 'other'; },
    (d) => { d.blocks_heading[0].level = 'h1'; },
    (d) => { d.blocks_paragraph[0].id = {}; },
    (d) => { d.blocks_paragraph_runs[0].href = 'javascript:alert(1)'; },
    (d) => { d.blocks_list_items[0]._order = 2; },
    (d) => { d.blocks_image[0].media_id = '5'; },
    (d) => { d.rels[0].path = 'other'; },
    (d) => { d.rels.push({ ...d.rels[0], _order: 2 }); },
    (d) => { d.blocks_heading = Array.from({ length: 49 }, (_, i) => block(i + 1, { text: 'x', level: 'h2' })); },
  ];
  for (const mutate of variants) {
    const data = fixtures();
    mutate(data);
    await assert.rejects(readDraftStructure(client(data), 42), { message: 'Estrutura editorial incompatível.' });
  }
});

test('leitura editorial não mascara falhas de consulta', async () => {
  const error = new Error('synthetic-query-failure');
  await assert.rejects(readDraftStructure({ async query() { throw error; } }, 42), (actual) => actual === error);
});
