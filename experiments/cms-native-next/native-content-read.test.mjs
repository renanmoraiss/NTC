import assert from 'node:assert/strict';
import test from 'node:test';
import { readNativeContent, validContentRead } from './native-content-read.mts';

const author = { id: 5, role: 'author', status: 'active', assurance: 'mfa' };
const request = { collection: 'entries', after: 7 };

function pageClient(rows) {
  const calls = [];
  const client = {
    async query(sql, parameters) {
      calls.push({ sql, parameters });
      return { rows };
    },
  };
  return { client, calls };
}

test('a leitura aceita apenas coleção cadastrada e cursor inteiro no intervalo SQL', () => {
  assert.equal(validContentRead(request), true);
  assert.equal(validContentRead({ collection: 'media', after: 2147483647 }), true);
  for (const data of [
    null,
    [],
    { collection: 'constructor', after: 0 },
    { collection: '__proto__', after: 0 },
    { collection: 'users', after: 0 },
    { collection: 'entries', after: '1' },
    { collection: 'entries', after: -1 },
    { collection: 'entries', after: 1.5 },
    { collection: 'entries', after: 2147483648 },
    { collection: 'entries', after: 0, limit: 99 },
  ]) {
    assert.equal(validContentRead(data), false);
  }
});

test('preserva filtros de propriedade, parâmetros e paginação sem expor a linha SQL', async () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({
    id: i + 8,
    owner_id: 5,
    title: `Página ${i + 1}`,
    _status: 'draft',
  }));
  const { client, calls } = pageClient(rows);
  const result = await readNativeContent(client, author, request);
  assert.equal(result.collection, 'entries');
  assert.equal(result.docs.length, 20);
  assert.equal(result.next, 27);
  assert.deepEqual(result.docs[0], { id: 8, title: 'Página 1', status: 'draft' });
  assert.equal(result.docs.at(-1).id, 27);
  assert.match(calls[0].sql, /FROM public\.entries/);
  assert.match(calls[0].sql, /owner_id = \$2/);
  assert.match(calls[0].sql, /ORDER BY id LIMIT \$4 FOR SHARE/);
  assert.deepEqual(calls[0].parameters, [false, 5, 7, 21]);

  const review = pageClient([{ id: 9, owner_id: 8, title: null, _status: null }]);
  assert.deepEqual(
    await readNativeContent(
      review.client,
      { ...author, role: 'editor' },
      {
        collection: 'media',
        after: 0,
      },
    ),
    { collection: 'media', docs: [{ id: 9, title: null, status: null }], next: null },
  );
  assert.match(review.calls[0].sql, /FROM public\.media/);
  assert.deepEqual(review.calls[0].parameters, [true, 5, 0, 21]);
});

test('recusa chamadas sem MFA antes do SQL e bloqueia projeções que violam o contrato', async () => {
  const skipped = pageClient([]);
  assert.equal(
    await readNativeContent(skipped.client, { ...author, assurance: 'password' }, request),
    false,
  );
  assert.equal(
    await readNativeContent(skipped.client, author, { ...request, collection: 'users' }),
    false,
  );
  assert.equal(skipped.calls.length, 0);

  const row = { id: 9, owner_id: 5, title: 'Página', _status: 'published' };
  for (const rows of [
    [null],
    [{ ...row, id: '9' }],
    [{ ...row, owner_id: 8 }],
    [{ ...row, _status: 'unknown' }],
    [{ ...row, title: 'a'.repeat(301) }],
    Array(22).fill(row),
  ]) {
    const { client } = pageClient(rows);
    await assert.rejects(
      readNativeContent(client, author, request),
      /Projeção de conteúdo incompatível/,
    );
  }
});
