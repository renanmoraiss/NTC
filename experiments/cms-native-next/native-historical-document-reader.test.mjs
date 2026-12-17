import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectHistoricalRevisionPair,
  readHistoricalDocument,
} from './native-historical-document-reader.mts';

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

const latest = { id: 29, latest: true, status: 'draft', same_timestamps: true };
const stored = { ...document, title: 'Título original' };

function revisionFixture({
  base = [stored],
  versions = [latest],
  versionCount = versions.length,
  snapshot = [stored],
} = {}) {
  const calls = [];
  const client = {
    async query(sql, values) {
      const [, table] = /FROM public\.(\w+)/.exec(sql);
      calls.push(values);
      if (table === 'entries') return { rows: base, rowCount: base.length };
      if (sql.includes('same_timestamps')) {
        assert.match(sql, /WHERE v\.parent_id = \$1 ORDER BY v\.id DESC LIMIT 2/);
        assert.deepEqual(values, [7]);
        return { rows: versions, rowCount: versionCount };
      }
      if (table === '_entries_v') {
        assert.deepEqual(values, [29, 7]);
        return { rows: snapshot, rowCount: snapshot.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return { client, calls };
}

const projectForReview = ({ title, body }) => ({ title, body });
const blockedRevision = (reason) => ({ classification: 'blocked', reason, authorized: false });

test('reconhece apenas a revisão única equivalente como evidência, sem conceder autorização', async () => {
  const { client, calls } = revisionFixture({
    snapshot: [{ ...stored, internal: 'campo fora da projeção deste teste' }],
  });
  const projections = [];
  const result = await inspectHistoricalRevisionPair(client, 7, limits, (doc) => {
    projections.push(doc);
    return projectForReview(doc);
  });
  assert.deepEqual(result, {
    classification: 'revision-pair-matched',
    revision: 29,
    authorized: false,
  });
  assert.equal(projections.length, 2);
  assert.equal(projections[0].internal, undefined);
  assert.equal(projections[1].internal, 'campo fora da projeção deste teste');
  assert.equal(
    calls.filter((values) => values.length === 2 && values[0] === 29 && values[1] === 7).length,
    1,
  );
});

test('recusa revisão ausente, ambígua ou linha inválida antes de consultar seu conteúdo', async () => {
  for (const [options, reason] of [
    [{ base: [] }, 'entry-missing'],
    [{ base: [{ ...stored, _status: 'published' }] }, 'not-draft'],
    [{ versions: [] }, 'snapshot-missing'],
    [{ versions: [latest, { ...latest, id: 28 }] }, 'multiple-versions-require-review'],
    [{ versions: [null] }, 'snapshot-state'],
    [{ versionCount: 2 }, 'snapshot-state'],
    [{ versions: [{ ...latest, status: 'published' }] }, 'snapshot-state'],
    [{ versions: [{ ...latest, latest: false }] }, 'snapshot-state'],
    [{ versions: [{ ...latest, id: '29' }] }, 'snapshot-state'],
    [{ versions: [{ ...latest, same_timestamps: false }] }, 'snapshot-timestamp-divergence'],
    [{ versions: [{ ...latest, same_timestamps: 'true' }] }, 'snapshot-timestamp-divergence'],
  ]) {
    const { client, calls } = revisionFixture(options);
    assert.deepEqual(
      await inspectHistoricalRevisionPair(client, 7, limits, projectForReview),
      blockedRevision(reason),
    );
    assert.ok(!calls.some((values) => values.length === 2 && values[0] === 29));
  }
});

test('conserva a divergência de conteúdo e propaga a recusa do normalizador', async () => {
  for (const snapshot of [[], [{ ...stored, title: 'Outro título' }]]) {
    const { client } = revisionFixture({ snapshot });
    assert.deepEqual(
      await inspectHistoricalRevisionPair(client, 7, limits, projectForReview),
      blockedRevision('snapshot-content-divergence'),
    );
  }
  const { client, calls } = revisionFixture();
  const error = new Error('Projeção de conteúdo inválida');
  await assert.rejects(
    inspectHistoricalRevisionPair(client, 7, limits, () => {
      throw error;
    }),
    error,
  );
  assert.ok(!calls.some((values) => values.length === 2 && values[0] === 29));
});
