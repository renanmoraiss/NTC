import assert from 'node:assert/strict';
import test from 'node:test';
import { readNativeContent, validContentRead } from './native-content-read.mts';

const author = { id: 42, role: 'author', status: 'active', assurance: 'mfa' };
const reviewer = { ...author, role: 'editor' };
const input = { collection: 'entries', after: 0 };
const row = { id: 1, owner_id: 42, title: 'Título', _status: 'draft', secret: 'not exposed' };
function fixture(rows = [row]) {
  const calls = [];
  return { calls, client: { async query(sql, values) { calls.push({ sql, values }); return { rows }; } } };
}

test('contrato aceita somente coleções conhecidas e cursor inteiro no intervalo', () => {
  for (const collection of ['entries', 'categories', 'laboratories', 'equipment', 'publications', 'projects', 'services', 'people', 'partners', 'media']) assert.equal(validContentRead({ collection, after: 2147483647 }), true);
  for (const value of [null, [], 1, {}, { ...input, extra: true }, { ...input, collection: 'users' }, { ...input, collection: 'entries; DROP TABLE users' }, ...[-1, 1.1, '0', NaN, Infinity, 2147483648].map(after => ({ ...input, after }))]) assert.equal(validContentRead(value), false);
});

test('nega entrada ou ator sem MFA antes da consulta', async () => {
  const f = fixture();
  for (const actor of [null, { ...author, assurance: 'password' }, { ...author, status: 'suspended' }, { ...author, role: 'unknown' }]) assert.equal(await readNativeContent(f.client, actor, input), false);
  assert.equal(await readNativeContent(f.client, author, { ...input, collection: 'users' }), false);
  assert.equal(f.calls.length, 0);
});

test('autor consulta somente os próprios registros e retorna projeção mínima', async () => {
  const f = fixture();
  assert.deepEqual(await readNativeContent(f.client, author, input), { collection: 'entries', docs: [{ id: 1, title: 'Título', status: 'draft' }], next: null });
  assert.match(f.calls[0].sql, /FROM public\.entries/);
  assert.match(f.calls[0].sql, /owner_id = \$2/);
  assert.match(f.calls[0].sql, /LIMIT \$4 FOR SHARE/);
  assert.deepEqual(f.calls[0].values, [false, 42, 0, 21]);
  await assert.rejects(readNativeContent(fixture([{ ...row, owner_id: 43 }]).client, author, input), /Projeção/);
});

test('revisor pode ler registros de outro proprietário e mantém cursor parametrizado', async () => {
  const f = fixture([{ ...row, owner_id: 43, title: null, _status: 'published' }]);
  const result = await readNativeContent(f.client, reviewer, { collection: 'media', after: 12 });
  assert.deepEqual(result.docs, [{ id: 1, title: null, status: 'published' }]);
  assert.match(f.calls[0].sql, /FROM public\.media/);
  assert.deepEqual(f.calls[0].values, [true, 42, 12, 21]);
});

test('paginação retorna vinte documentos e cursor somente quando há próxima página', async () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({ ...row, id: i + 1 }));
  const result = await readNativeContent(fixture(rows).client, author, input);
  assert.equal(result.docs.length, 20);
  assert.equal(result.next, 20);
  assert.equal((await readNativeContent(fixture(rows.slice(0, 20)).client, author, input)).next, null);
  assert.deepEqual(await readNativeContent(fixture([]).client, author, input), { collection: 'entries', docs: [], next: null });
});

test('rejeita linhas malformadas, sem proprietário ou com status incompatível', async () => {
  for (const value of [null, [], { ...row, id: '1' }, { ...row, id: 0 }, { ...row, owner_id: null }, { ...row, title: 'x'.repeat(301) }, { ...row, title: 42 }, { ...row, _status: 'deleted' }]) await assert.rejects(readNativeContent(fixture([value]).client, reviewer, input), /Projeção/);
});
