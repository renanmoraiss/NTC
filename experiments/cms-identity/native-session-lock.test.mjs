import assert from 'node:assert/strict';
import test from 'node:test';
import { runNativeLockedSession } from './native-session-lock.mts';
import { SessionDenied } from './native-session-service.mts';

const user = { id: 42, _sid: 'sid', role: 'author' };
const session = { id: 42, sid: 'sid', fresh: true };
function fixture(options = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (options.fail === sql) throw new Error('SQL failure');
      let rows = [];
      if (sql.includes('AS allowed')) rows = options.identity ?? [{ allowed: true }];
      if (sql.includes('SELECT consumed')) rows = options.marker ?? [{ consumed: true }];
      if (sql.includes('FOR UPDATE OF u, s')) rows = options.sessions ?? [session];
      return { rows, rowCount: rows.length, command: sql === 'COMMIT' && options.commitTag ? options.commitTag : sql.trim().split(' ')[0] };
    },
    release(discard) { calls.push({ sql: 'release', params: discard }); },
  };
  const pool = { async connect() { calls.push({ sql: 'connect' }); return client; } };
  const authenticate = async (token) => {
    assert.equal(token, 'token');
    calls.push({ sql: 'authenticate' });
    return Object.hasOwn(options, 'user') ? options.user : user;
  };
  const work = async (c, s) => {
    assert.equal(c, client);
    assert.deepEqual(s, session);
    calls.push({ sql: 'work' });
    if (options.workError) throw new Error('work failure');
    return 'result';
  };
  return { calls, run: () => runNativeLockedSession(pool, authenticate, 'token', work) };
}
const commands = (f) => f.calls.map(c => c.sql);

test('autentica após singleton, vincula sessão persistida e confirma antes de retornar', async () => {
  const f = fixture();
  assert.equal(await f.run(), 'result');
  const order = commands(f);
  assert.ok(order.findIndex(sql => sql.includes('SELECT consumed')) < order.indexOf('authenticate'));
  assert.ok(order.indexOf('authenticate') < order.findIndex(sql => sql.includes('FOR UPDATE OF u, s')));
  const locked = f.calls.find(c => c.sql.includes('FOR UPDATE OF u, s'));
  assert.deepEqual(locked.params, [42, 'sid']);
  assert.match(locked.sql, /expires_at > clock_timestamp\(\)/);
  assert.match(locked.sql, /u.status = 'active' AND u._verified IS TRUE/);
  assert.deepEqual(order.slice(-3), ['work', 'COMMIT', 'release']);
  assert.equal(f.calls.at(-1).params, false);
});

test('nega banco ou singleton não autorizado antes da autenticação', async () => {
  for (const options of [{ identity: [{ allowed: false }] }, { marker: [] }, { marker: [{ consumed: false }] }, { marker: [{ consumed: true }, { consumed: true }] }]) {
    const f = fixture(options);
    await assert.rejects(f.run(), SessionDenied);
    assert.equal(commands(f).includes('authenticate'), false);
    assert.equal(commands(f).includes('work'), false);
    assert.deepEqual(commands(f).slice(-2), ['ROLLBACK', 'release']);
  }
});

test('nega usuário não autenticado antes da leitura de sessão', async () => {
  const f = fixture({ user: null });
  await assert.rejects(f.run(), SessionDenied);
  assert.equal(commands(f).some(sql => sql.includes('FOR UPDATE OF u, s')), false);
  assert.equal(commands(f).includes('work'), false);
});

test('nega sessão ausente, divergente ou malformada sem executar mutação', async () => {
  for (const sessions of [[], [{ ...session, sid: 'other' }], [{ ...session, id: 43 }], [{ ...session, fresh: 'true' }], [session, session]]) {
    const f = fixture({ sessions });
    await assert.rejects(f.run());
    assert.equal(commands(f).includes('work'), false);
    assert.equal(commands(f).includes('COMMIT'), false);
    assert.deepEqual(commands(f).slice(-2), ['ROLLBACK', 'release']);
  }
});

test('falha de callback faz rollback; commit incerto descarta conexão sem retry', async () => {
  const broken = fixture({ workError: true });
  await assert.rejects(broken.run(), /work failure/);
  assert.deepEqual(commands(broken).slice(-3), ['work', 'ROLLBACK', 'release']);
  const uncertain = fixture({ fail: 'COMMIT' });
  await assert.rejects(uncertain.run(), /commit de fator não confirmado/);
  assert.equal(commands(uncertain).includes('ROLLBACK'), false);
  assert.equal(uncertain.calls.at(-1).params, true);
  assert.equal(commands(uncertain).filter(sql => sql === 'work').length, 1);
});

test('resposta ROLLBACK ao COMMIT não libera resultado do callback', async () => {
  const f = fixture({ commitTag: 'ROLLBACK' });
  await assert.rejects(f.run(), /commit de fator não confirmado/);
  assert.deepEqual(commands(f).slice(-3), ['work', 'COMMIT', 'release']);
  assert.equal(f.calls.at(-1).params, true);
  assert.equal(commands(f).filter(sql => sql === 'work').length, 1);
});
