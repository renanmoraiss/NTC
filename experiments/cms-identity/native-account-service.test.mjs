import assert from 'node:assert/strict';
import test from 'node:test';
import { changeNativeAccountCore, AccountChangeDenied } from './native-account-service.mts';

const admin = { id: 1, role: 'administrator', status: 'active', _verified: true };
const editor = { id: 2, role: 'editor', status: 'active', _verified: true };
const change = { actorId: 1, targetId: 2, field: 'role', value: 'author' };
function fixture(options = {}) {
  const calls = [];
  const client = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (options.fail?.includes(sql)) throw new Error('falha simulada');
      let rows = [], rowCount = 1;
      if (sql.includes('AS allowed')) rows = [{ allowed: options.allowed ?? true }];
      if (sql.includes('SELECT consumed')) rows = [{ consumed: options.consumed ?? true }];
      if (sql.includes('ANY($1::integer[])')) rows = options.accounts ?? [admin, editor];
      if (sql.includes('AS present')) rows = [{ present: options.remaining ?? true }];
      if (sql.startsWith('UPDATE')) rowCount = options.updated ?? 1;
      if (sql.startsWith('DELETE')) rowCount = 3;
      if (sql.startsWith('INSERT')) rowCount = options.auditCount ?? 1;
      return { rows, rowCount };
    },
    release(discard) { calls.push({ sql: 'release', values: discard }); },
  };
  return { calls, pool: { async connect() { calls.push({ sql: 'connect' }); return client; } } };
}
const commands = (f) => f.calls.map((c) => c.sql);

test('alteração de papel revoga sessões e audita antes do commit no mesmo cliente', async () => {
  const f = fixture();
  assert.deepEqual(await changeNativeAccountCore(f.pool, change, true), { changed: true, revokedSessions: 3 });
  assert.deepEqual(f.calls.find(c => c.sql.includes('ANY(')).values, [[1, 2]]);
  const update = f.calls.find(c => c.sql.startsWith('UPDATE'));
  assert.match(update.sql, /SET role = \$1/);
  assert.deepEqual(update.values, ['author', 2]);
  assert.deepEqual(f.calls.find(c => c.sql.startsWith('DELETE')).values, [2]);
  assert.deepEqual(f.calls.find(c => c.sql.startsWith('INSERT')).values.slice(1), ['account.role', 'accepted', 1, 2]);
  assert.deepEqual(commands(f).slice(-2), ['COMMIT', 'release']);
  assert.equal(f.calls.at(-1).values, false);
});

test('entrada inválida não conecta e alterações sem efeito não revogam sessões', async () => {
  const invalid = fixture();
  await assert.rejects(changeNativeAccountCore(invalid.pool, { ...change, value: 'active' }), AccountChangeDenied);
  assert.equal(invalid.calls.length, 0);
  const f = fixture();
  assert.deepEqual(await changeNativeAccountCore(f.pool, { ...change, value: 'editor' }, true), { changed: false, revokedSessions: 0 });
  assert.equal(commands(f).some(sql => /^(UPDATE|DELETE|INSERT)/.test(sql)), false);
});

test('recusa fixture, marcador e ator inelegível sem alterar conta', async () => {
  for (const options of [{ allowed: false }, { consumed: false }, { accounts: [editor] }, { accounts: [{ ...admin, _verified: false }, editor] }]) {
    const f = fixture(options);
    await assert.rejects(changeNativeAccountCore(f.pool, change), AccountChangeDenied);
    assert.equal(commands(f).some(sql => /^(UPDATE|DELETE|INSERT)/.test(sql)), false);
    assert.deepEqual(commands(f).slice(-2), ['ROLLBACK', 'release']);
  }
});

test('último administrador não pode perder elegibilidade; outro administrador permite alteração', async () => {
  const self = { actorId: 1, targetId: 1, field: 'status', value: 'suspended' };
  const denied = fixture({ remaining: false });
  await assert.rejects(changeNativeAccountCore(denied.pool, self), AccountChangeDenied);
  assert.equal(commands(denied).some(sql => sql.startsWith('UPDATE')), false);
  const allowed = fixture();
  assert.equal((await changeNativeAccountCore(allowed.pool, self)).changed, true);
  assert.deepEqual(allowed.calls.find(c => c.sql.includes('AS present')).values, [1]);
  assert.deepEqual(allowed.calls.find(c => c.sql.startsWith('UPDATE')).values, ['suspended', 1]);
});

test('falhas de gravação e auditoria provocam rollback sem commit', async () => {
  for (const options of [{ updated: 0 }, { auditCount: 0 }]) {
    const f = fixture(options);
    await assert.rejects(changeNativeAccountCore(f.pool, change, true), /não confirmad/);
    assert.equal(commands(f).includes('COMMIT'), false);
    assert.deepEqual(commands(f).slice(-2), ['ROLLBACK', 'release']);
    assert.equal(f.calls.at(-1).values, false);
  }
});

test('commit ou rollback incerto descarta conexão e não repete a operação', async () => {
  const commit = fixture({ fail: ['COMMIT'] });
  await assert.rejects(changeNativeAccountCore(commit.pool, change), /Resultado do commit não confirmado/);
  assert.equal(commands(commit).includes('ROLLBACK'), false);
  assert.equal(commit.calls.at(-1).values, true);
  const rollback = fixture({ allowed: false, fail: ['ROLLBACK'] });
  await assert.rejects(changeNativeAccountCore(rollback.pool, change), /Rollback não confirmado/);
  assert.equal(rollback.calls.at(-1).values, true);
  assert.equal(commands(rollback).filter(sql => sql === 'connect').length, 1);
});
