import assert from 'node:assert/strict';
import test from 'node:test';
import { runMediaRights, validMediaRights } from './native-media-rights.mts';

const digest = 'a'.repeat(64);
const author = { id: 42, role: 'author', status: 'active', assurance: 'mfa' };
const editor = { ...author, id: 7, role: 'editor' };
const row = { id: 12, owner_id: 42, title: 'Imagem', alt: 'Descrição', rights: 'authorized', _status: 'published', sha256: digest };
const get = { command: 'get', id: 12 };
const revoke = { command: 'decide', id: 12, confirmed: true, decision: 'revoke', round: 0, sha256: digest };
function fixture(options = {}) {
  const calls = [];
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows = [];
    if (sql.includes('FOR UPDATE OF m')) rows = options.media ?? [row];
    if (sql.includes('ORDER BY round DESC')) rows = options.history ?? [];
    const rowCount = sql.startsWith('SELECT') ? rows.length : options.fail && sql.includes(options.fail) ? 0 : 1;
    return { rows, rowCount };
  } };
  return { client, calls };
}
const mutation = (f) => f.calls.some(c => /^(UPDATE|INSERT)/.test(c.sql));

test('contrato fechado recusa campos extras e decisões inválidas', async () => {
  assert.equal(validMediaRights(get), true);
  assert.equal(validMediaRights(revoke), true);
  for (const data of [null, [], { ...get, id: '12' }, { ...get, owner: 42 }, { ...revoke, confirmed: false }, { ...revoke, round: -1 }, { ...revoke, sha256: 'bad' }, { ...revoke, decision: 'delete' }]) {
    assert.equal(validMediaRights(data), false);
    const f = fixture();
    assert.equal((await runMediaRights(f.client, editor, data)).status, 400);
    assert.equal(f.calls.length, 0);
  }
});

test('exige MFA, propriedade para leitura e revisor para decisão', async () => {
  const f = fixture();
  assert.equal(await runMediaRights(f.client, { ...author, assurance: 'password' }, get), false);
  assert.equal(f.calls.length, 0);
  assert.equal((await runMediaRights(f.client, { ...author, id: 9 }, get)).status, 404);
  const projection = await runMediaRights(f.client, author, get);
  assert.deepEqual(projection, { status: 200, body: { id: 12, title: 'Imagem', alt: 'Descrição', sha256: digest, rights: 'authorized', round: 0, decisionAllowed: false } });
  assert.equal((await runMediaRights(f.client, author, revoke)).status, 403);
  assert.equal(mutation(f), false);
});

test('revogação mantém lock, parâmetros, histórico e auditoria na ordem', async () => {
  const f = fixture();
  const result = await runMediaRights(f.client, editor, revoke);
  assert.equal(result.status, 200);
  assert.equal(result.body.rights, 'restricted');
  assert.equal(result.body.round, 1);
  assert.match(f.calls[0].sql, /FOR UPDATE OF m/);
  assert.deepEqual(f.calls[0].values, [12]);
  assert.match(f.calls[2].sql, /rights = 'restricted', _status = 'draft'/);
  assert.deepEqual(f.calls[2].values, [12, 42]);
  assert.deepEqual(f.calls[3].values, [12, 1, 42, 7, digest, 'revoke', 'manual-availability']);
  assert.deepEqual(f.calls[4].values.slice(1), ['media.revoke', 'accepted', 7, 12]);
});

test('reautorização usa rodada seguinte sem reutilizar decisão anterior', async () => {
  const f = fixture({ media: [{ ...row, rights: 'restricted', _status: 'draft' }], history: [{ round: 1, decision: 'revoke', sha256: digest }] });
  const result = await runMediaRights(f.client, editor, { ...revoke, round: 1, decision: 'authorize' });
  assert.equal(result.body.rights, 'authorized');
  assert.equal(result.body.round, 2);
  assert.match(f.calls[2].sql, /rights = 'authorized', _status = 'published'/);
  assert.deepEqual(f.calls[4].values.slice(1), ['media.authorize', 'accepted', 7, 12]);
});

test('conflitos de estado, digest, rodada e linhas incompatíveis não escrevem', async () => {
  for (const [options, data] of [[{}, { ...revoke, round: 1 }], [{}, { ...revoke, sha256: 'b'.repeat(64) }], [{}, { ...revoke, decision: 'authorize' }], [{ media: [{ ...row, id: 13 }] }, revoke], [{ media: [{ ...row, _status: 'draft' }] }, revoke], [{ history: [{ round: '1', decision: 'authorize', sha256: digest }] }, revoke], [{ history: [{ round: 1, decision: 'authorize', sha256: 'b'.repeat(64) }] }, revoke], [{ media: [row, row] }, revoke]]) {
    const f = fixture(options);
    assert.equal((await runMediaRights(f.client, editor, data)).status, 409);
    assert.equal(mutation(f), false);
  }
});

test('falha de escrita ou auditoria é propagada ao callback transacional', async () => {
  for (const [fail, pattern] of [['UPDATE public.media', /Decisão/], ['INSERT INTO ntc_security.media_rights_decisions', /Histórico/], ['INSERT INTO ntc_security.events', /Auditoria/]]) {
    const f = fixture({ fail });
    await assert.rejects(runMediaRights(f.client, editor, revoke), pattern);
  }
});
