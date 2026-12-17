import assert from 'node:assert/strict';
import test from 'node:test';
import { insertSecurityEvent } from '../cms-identity/native-security-events.mts';
import { runMediaRights, validMediaRights } from './native-media-rights.mts';

const sha256 = 'a'.repeat(64);
const author = { id: 7, role: 'author', status: 'active', assurance: 'mfa' };
const editor = { ...author, id: 9, role: 'editor' };
const media = {
  id: 15,
  owner_id: author.id,
  title: 'Imagem',
  alt: null,
  sha256,
  rights: 'authorized',
  _status: 'published',
};
const get = { command: 'get', id: media.id };
const revoke = {
  command: 'decide',
  id: media.id,
  sha256,
  round: 0,
  confirmed: true,
  decision: 'revoke',
};

function sqlResult(...rows) {
  return { rowCount: rows.length, rows };
}

function fixture(...results) {
  const calls = [];
  const client = {
    async query(sql, parameters) {
      const result = results[calls.length];
      calls.push({ sql, parameters });
      assert.ok(result, 'Consulta adicional inesperada');
      return result;
    },
  };
  return { client, calls };
}

const failure = (status, error) => ({ status, body: { error } });

test('contrato de mídia aceita somente comandos, IDs, digest e confirmação previstos', async () => {
  assert.equal(validMediaRights(get), true);
  assert.equal(validMediaRights(revoke), true);
  for (const input of [
    null,
    [],
    { ...get, id: '15' },
    { ...get, id: 2147483648 },
    { ...get, after: 0 },
    { ...revoke, round: -1 },
    { ...revoke, confirmed: false },
    { ...revoke, decision: 'publish' },
    { ...revoke, sha256: sha256 + '\n' },
  ]) {
    assert.equal(validMediaRights(input), false);
  }
  const { client, calls } = fixture();
  assert.equal(await runMediaRights(client, { ...editor, assurance: 'password' }, get), false);
  assert.deepEqual(await runMediaRights(client, editor, null), failure(400, 'invalid_request'));
  assert.equal(calls.length, 0);
});

test('leitura preserva a projeção, a propriedade e a permissão de decidir', async () => {
  const own = fixture(sqlResult(media), sqlResult());
  assert.deepEqual(await runMediaRights(own.client, author, get), {
    status: 200,
    body: {
      id: media.id,
      title: media.title,
      alt: null,
      sha256,
      rights: 'authorized',
      round: 0,
      decisionAllowed: false,
    },
  });
  assert.match(own.calls[0].sql, /FOR UPDATE OF m/);
  assert.deepEqual(own.calls[0].parameters, [media.id]);
  const other = fixture(sqlResult({ ...media, owner_id: 44 }));
  assert.deepEqual(await runMediaRights(other.client, author, get), failure(404, 'not_found'));
  const unauthorized = fixture(sqlResult(media), sqlResult());
  assert.deepEqual(
    await runMediaRights(unauthorized.client, author, revoke),
    failure(403, 'forbidden'),
  );
  assert.equal(unauthorized.calls.length, 2);
});

test('decisão preserva a ordem e os vínculos da gravação, do histórico e da auditoria', async () => {
  const confirmed = { rowCount: 1, rows: [] };
  const testCases = [
    [media, sqlResult(), revoke, 'restricted', 'media.revoke'],
    [
      { ...media, rights: 'restricted', _status: 'draft' },
      sqlResult({
        round: 1,
        sha256,
        decision: 'revoke',
      }),
      { ...revoke, round: 1, decision: 'authorize' },
      'authorized',
      'media.authorize',
    ],
  ];
  for (const [stored, history, command, rights, action] of testCases) {
    const { client, calls } = fixture(sqlResult(stored), history, confirmed, confirmed, confirmed);
    const result = await runMediaRights(client, editor, command);
    assert.equal(result.status, 200);
    assert.equal(result.body.rights, rights);
    assert.equal(result.body.round, command.round + 1);
    assert.equal(result.body.decisionAllowed, true);
    assert.equal(calls.length, 5);
    assert.match(calls[2].sql, /UPDATE public.media SET rights = /);
    assert.deepEqual(calls[2].parameters, [media.id, author.id]);
    assert.match(calls[3].sql, /INSERT INTO ntc_security.media_rights_decisions/);
    assert.deepEqual(calls[3].parameters, [
      media.id,
      command.round + 1,
      author.id,
      editor.id,
      sha256,
      command.decision,
      'manual-availability',
    ]);
    assert.equal(calls[4].sql, insertSecurityEvent);
    assert.deepEqual(calls[4].parameters.slice(1), [action, 'accepted', editor.id, media.id]);
  }
});

test('linhas SQL incompatíveis e decisões obsoletas bloqueiam a escrita', async () => {
  const malformed = fixture(sqlResult({ ...media, id: 16 }));
  assert.deepEqual(
    await runMediaRights(malformed.client, editor, revoke),
    failure(409, 'conflict'),
  );
  for (const [rows, command] of [
    [sqlResult({ round: 1, sha256, decision: 'unknown' }), revoke],
    [sqlResult({ round: '1', sha256, decision: 'authorize' }), revoke],
    [sqlResult({ round: 1, sha256: 'b'.repeat(64), decision: 'authorize' }), revoke],
    [{ rowCount: 1, rows: [] }, revoke],
    [sqlResult(), { ...revoke, round: 1 }],
  ]) {
    const { client, calls } = fixture(sqlResult(media), rows);
    assert.deepEqual(await runMediaRights(client, editor, command), failure(409, 'conflict'));
    assert.equal(calls.length, 2);
  }
});
