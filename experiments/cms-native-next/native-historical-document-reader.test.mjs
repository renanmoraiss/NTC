import assert from 'node:assert/strict';
import test from 'node:test';
import { readHistoricalDocument } from './native-historical-document-reader.mts';

const limits = { blockLimit: 4, runLimit: 2, itemLimit: 2 };
const document = {
  id: 7,
  publicationDate: new Date('2020-01-02T04:05:06.789Z'),
  sourceModified: '2020-01-02T01:05:06.789-03:00',
  _status: 'draft',
};

function fixture(tables) {
  const calls = [];
  const client = {
    async query(sql, values) {
      const [, table] = /FROM public\.(\w+)/.exec(sql);
      calls.push({ table, values, sql });
      assert.ok(Object.hasOwn(tables, table), table);
      const rows = tables[table];
      return { rows, rowCount: rows.length };
    },
  };
  return { client, calls };
}

test('projeção histórica preserva a ordem conjunta, campos opcionais e IDs lógicos da versão', async () => {
  for (const version of [false, true]) {
    const prefix = version ? '_entries_v' : 'entries';
    const path = version ? 'version.' : '';
    const parent = version ? 29 : 7;
    const identity = (id, name) => (version ? { id, _uuid: name } : { id: name });
    const block = (id, name, order, fields) => ({
      ...identity(id, name),
      _order: order,
      _path: path + 'body',
      block_name: null,
      ...fields,
    });
    const run = { text: 'Trecho', format: 'plain', href: null };
    const { client, calls } = fixture({
      [prefix]: [document],
      [prefix + '_blocks_paragraph']: [block(11, 'p', 2, { block_name: 'Histórico' })],
      [prefix + '_blocks_heading']: [block(12, 'h', 1, { text: 'Título', level: 'h2' })],
      [prefix + '_blocks_list']: [block(13, 'l', 4, { style: 'ordered' })],
      [prefix + '_blocks_image']: [
        block(14, 'i', 3, { media_id: 2, alt: 'Imagem', caption: null }),
      ],
      [prefix + '_blocks_paragraph_runs']: [
        { ...identity(21, 'pr'), _parent_id: version ? 11 : 'p', _order: 1, ...run },
      ],
      [prefix + '_blocks_list_items']: [
        { ...identity(22, 'li'), _parent_id: version ? 13 : 'l', _order: 1 },
      ],
      [prefix + '_blocks_list_items_runs']: [
        { ...identity(23, 'lr'), _parent_id: version ? 22 : 'li', _order: 1, ...run, href: '' },
      ],
      [prefix + '_rels']: [
        { _order: 1, path: path + 'categories', categories_id: 18 },
        { _order: 2, path: path + 'categories', categories_id: 12 },
      ],
    });
    assert.deepEqual(await readHistoricalDocument(client, 7, version ? parent : null, limits), {
      ...document,
      publicationDate: '2020-01-02T04:05:06.789Z',
      body: [
        { id: 'h', blockType: 'heading', blockName: null, text: 'Título', level: 'h2' },
        { id: 'p', blockType: 'paragraph', blockName: 'Histórico', runs: [{ id: 'pr', ...run }] },
        { id: 'i', blockType: 'image', blockName: null, media: 2, alt: 'Imagem', caption: null },
        {
          id: 'l',
          blockType: 'list',
          blockName: null,
          style: 'ordered',
          items: [{ id: 'li', runs: [{ id: 'lr', ...run, href: '' }] }],
        },
      ],
      categories: [18, 12],
    });
    assert.deepEqual(calls[0].values, version ? [parent, 7] : [7]);
    assert.deepEqual(calls[1].values, [parent, 4097]);
    assert.deepEqual(calls[5].values, [[version ? 11 : 'p'], 4093]);
    assert.match(calls[5].sql, version ? /integer\[\]/ : /varchar\[\]/);
    assert.deepEqual(calls.at(-1).values, [parent, 4090]);
  }
});

test('projeção distingue documento ausente de linha SQL incompatível', async () => {
  const { client } = fixture({ entries: [] });
  assert.equal(await readHistoricalDocument(client, 7, null, limits), null);
  for (const rows of [
    [null],
    [{ ...document, id: 8 }],
    [{ ...document, publicationDate: '2020-01-01' }],
  ]) {
    const { client } = fixture({ entries: rows });
    await assert.rejects(
      readHistoricalDocument(client, 7, null, limits),
      /Projeção histórica incompatível/,
    );
  }
});

test('projeção interrompe leitura com orçamento excedido, ordem ou parentesco inválido', async () => {
  const paragraph = { id: 'p', _path: 'body', _order: 1 };
  for (const rows of [
    Array(4097).fill(paragraph),
    [{ ...paragraph, _order: '1' }],
    [{ ...paragraph, _path: 'version.body' }],
  ]) {
    const { client } = fixture({ entries: [document], entries_blocks_paragraph: rows });
    await assert.rejects(
      readHistoricalDocument(client, 7, null, limits),
      /Projeção histórica incompatível/,
    );
  }
  const { client } = fixture({
    entries: [document],
    entries_blocks_paragraph: [paragraph],
    entries_blocks_heading: [],
    entries_blocks_list: [],
    entries_blocks_image: [],
    entries_blocks_paragraph_runs: [{ id: 'r', _parent_id: 'outro', _order: 1 }],
  });
  await assert.rejects(
    readHistoricalDocument(client, 7, null, limits),
    /Projeção histórica incompatível/,
  );
});
