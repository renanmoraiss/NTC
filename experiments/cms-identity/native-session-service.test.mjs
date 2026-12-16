import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeSessionService, SessionDenied } from './native-session-service.mts';

const user = { id: 42, _sid: 'sid', role: 'author' };
const input = { email: ' USER@EXAMPLE.COM ', password: ' pass ' };
function fixture(options = {}) {
  const calls = [];
  const value = (key, fallback) => Object.hasOwn(options, key) ? options[key] : fallback;
  const tx = {
    async account(email) { calls.push(['account', email]); return value('account', { id: 42, status: 'active', _verified: true }); },
    async login(email, password) { calls.push(['login', email, password]); return value('token', 'a.b.c'); },
    async authenticate(token) { calls.push(['tx-auth', token]); return value('txUser', user); },
    async present(u) { assert.equal(u, user); calls.push('present'); return value('present', true); },
    async logout(u) { assert.equal(u, user); calls.push('logout'); return value('logout', true); },
    async audit(action, id) { calls.push(['audit', action, id]); if (options.auditError) throw new Error('audit failed'); },
  };
  const deps = {
    async serial(work) { calls.push('serial'); return work(); },
    async transaction(work) { calls.push('begin'); const result = await work(tx); calls.push('commit'); return result; },
    requireClosed() { calls.push('closed'); if (options.closedError) throw new Error('closed failed'); },
    async authenticate(token) { calls.push(['auth', token]); return value('postUser', user); },
    async persisted(u) { assert.equal(u, user); calls.push('persisted'); return value('persisted', true); },
    async absent(id, sid) { calls.push(['absent', id, sid]); return value('absent', true); },
  };
  return { calls, service: createNativeSessionService(deps) };
}

test('login normaliza entrada, audita e confirma sessão somente após commit', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.login(input, true), { token: 'a.b.c' });
  assert.deepEqual(f.calls, ['serial', 'begin', ['account', 'user@example.com'], ['login', 'user@example.com', ' pass '], ['tx-auth', 'a.b.c'], ['audit', 'login', 42], 'commit', ['auth', 'a.b.c'], 'persisted']);
});

test('login rejeita entrada, conta inelegível, token ausente e identidade divergente', async () => {
  const invalid = fixture();
  await assert.rejects(invalid.service.login({ ...input, role: 'administrator' }), SessionDenied);
  assert.deepEqual(invalid.calls, []);
  for (const options of [{ account: null }, { account: { id: 42, status: 'suspended', _verified: true } }, { token: null }, { txUser: null }, { txUser: { ...user, id: 43 } }]) {
    const f = fixture(options);
    await assert.rejects(f.service.login(input), SessionDenied);
    assert.equal(f.calls.includes('commit'), false);
  }
});

test('login recusa confirmação pós-commit inconsistente e falha de auditoria', async () => {
  for (const options of [{ postUser: null }, { postUser: { ...user, _sid: 'other' } }, { persisted: false }]) {
    const f = fixture(options);
    await assert.rejects(f.service.login(input), SessionDenied);
    assert.ok(f.calls.includes('commit'));
  }
  const f = fixture({ auditError: true });
  await assert.rejects(f.service.login(input, true), /audit failed/);
  assert.equal(f.calls.includes('commit'), false);
});

test('logout confirma revogação física após commit', async () => {
  const f = fixture();
  assert.equal(await f.service.logout('a.b.c', true), true);
  assert.deepEqual(f.calls, ['serial', 'begin', ['tx-auth', 'a.b.c'], 'present', 'logout', ['audit', 'logout', 42], 'commit', ['absent', 42, 'sid']]);
});

test('logout recusa sessão ausente ou operação não confirmada', async () => {
  for (const options of [{ txUser: null }, { present: false }, { logout: false }, { absent: false }]) {
    const f = fixture(options);
    await assert.rejects(f.service.logout('a.b.c'), SessionDenied);
    assert.equal(f.calls.includes('commit'), options.absent === false);
  }
});

test('inspeção verifica fixture e persistência, sem elevar assurance', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.inspect('a.b.c'), { id: 42, role: 'author', assurance: 'password' });
  assert.deepEqual(f.calls, ['closed', ['auth', 'a.b.c'], 'persisted']);
  assert.equal(await fixture({ persisted: false }).service.inspect('a.b.c'), null);
  assert.equal(await fixture({ postUser: null }).service.inspect('a.b.c'), null);
  const denied = fixture({ closedError: true });
  await assert.rejects(denied.service.inspect('a.b.c'), /closed failed/);
  assert.deepEqual(denied.calls, ['closed']);
});
