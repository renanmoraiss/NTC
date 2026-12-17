import assert from 'node:assert/strict';
import test from 'node:test';
import { bindFixtureQuery, parseFixturePayload } from './fixture-query.mts';

const schema = 'ntc_identity_test_0123456789abcdef';

test('fixture parameters preserve restricted SQL literals and schema', () => {
  assert.equal(
    bindFixtureQuery('SELECT ntc_identity.f($1, $2, $3, $1)', schema, ['42', Buffer.from([0, 255]), 'enrollment']),
    "SELECT ntc_identity_test_0123456789abcdef.f('42', decode('00ff', 'hex'), 'enrollment', '42')",
  );
  assert.equal(bindFixtureQuery('SELECT ntc_authority.f($1)', schema, ['authentication']), "SELECT ntc_authority.f('authentication')");
  assert.equal(bindFixtureQuery('SELECT ntc_identity.f()', schema + '_restore', []), 'SELECT ' + schema + '_restore.f()');
});

test('rejects unsafe or missing values and nonfixture schemas', () => {
  for (const value of [undefined, null, 1, "1'); DROP SCHEMA public; --", 'arbitrary']) {
    assert.throws(() => bindFixtureQuery('SELECT $1', schema, [value]));
  }
  assert.throws(() => bindFixtureQuery('SELECT $2', schema, ['1']));
  assert.throws(() => bindFixtureQuery('SELECT 1', 'ntc_identity', []));
});

test('decodes bytea output and preserves ordinary JSON fields', () => {
  const result = parseFixturePayload('{"nonce":"\\\\x00ff","ciphertext":"\\\\x","auth_tag":"\\\\xaabb","id":"42"}\n{"present":true}', false);
  assert.deepEqual(result, { rows: [{ nonce: Buffer.from([0, 255]), ciphertext: Buffer.alloc(0), auth_tag: Buffer.from([170, 187]), id: '42' }, { present: true }] });
  assert.deepEqual(parseFixturePayload('', false), { rows: [] });
});

test('only exact commit and rollback tags accepted; malformed data rejected', () => {
  for (const command of ['COMMIT', 'ROLLBACK']) assert.deepEqual(parseFixturePayload(command, true), { rows: [], command });
  for (const value of ['', 'COMMIT extra', 'UPDATE 1']) assert.throws(() => parseFixturePayload(value, true));
  for (const value of ['null', '[]', '{', '{"nonce":"wrong"}', '{"nonce":"\\\\x0"}']) assert.throws(() => parseFixturePayload(value, false));
});
