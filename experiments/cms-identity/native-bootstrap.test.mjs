import assert from 'node:assert/strict';
import test from 'node:test';
import { BootstrapClosed, createNativeBootstrapAdapter } from './native-bootstrap.mts';

const input = { email: 'fixture@example.invalid', password: 'a'.repeat(64) };
function fixture({ allowed = true, consumed = false, persisted = true, replace = false } = {}) {
  const calls = [];
  const handle = {};
  const db = {
    sessions: { tx: { db: handle } },
    poolOptions: { connectionString: 'fixture' },
    async beginTransaction(options) {
      assert.deepEqual(options, { isolationLevel: 'read committed' });
      calls.push('begin');
      return 'tx';
    },
    async execute({ db: actual, sql }) {
      assert.equal(actual, handle);
      calls.push(sql);
      if (sql === 'marker') return { rows: [{ consumed }], rowCount: 1 };
      if (sql === 'existing') return { rows: [{ present: false }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    async commitTransaction(id) {
      assert.equal(id, 'tx');
      calls.push('commit');
      delete db.sessions[id];
    },
    async rollbackTransaction() {
      calls.push('rollback');
    },
    pool: {
      async query(sql, values) {
        assert.match(sql, /u\._verified IS FALSE$/);
        assert.deepEqual(values, [12, input.email]);
        assert.equal(db.sessions.tx, undefined);
        calls.push('persisted');
        return { rows: persisted ? [{ administrator_id: 12 }] : [], rowCount: Number(persisted) };
      },
    },
  };
  const payload = {
    db,
    config: { admin: { disable: true }, graphQL: { disable: true } },
    collections: { users: { config: { endpoints: false, auth: { verify: true, useSessions: true } } } },
  };
  const bootstrap = createNativeBootstrapAdapter({
    readEnvironment() { calls.push('environment'); return { connectionString: 'fixture' }; },
    allowed() { calls.push('allowed'); return allowed; },
    statements() {
      calls.push('statements');
      return { lockTimeout: 'lock', statementTimeout: 'timeout', marker: 'marker', existing: 'existing', consume: (id) => 'consume:' + id };
    },
    async createRequest(instance, id) {
      assert.equal(instance, payload);
      calls.push('request');
      return { transactionID: id };
    },
    async createUser(instance, options) {
      assert.equal(instance, payload);
      assert.deepEqual(options, {
        collection: 'users', data: { ...input, role: 'administrator', status: 'active' },
        overrideAccess: true, disableVerificationEmail: true, req: { transactionID: 'tx' },
      });
      calls.push('create');
      if (replace) db.sessions.tx.db = {};
      return { id: 12 };
    },
  });
  return { calls, payload, run: (data = input) => bootstrap(payload, data) };
}

test('typed bootstrap preserves the original handle, fixed creation options and post-commit read', async () => {
  const f = fixture();
  assert.deepEqual(await f.run(), { id: 12 });
  assert.deepEqual(f.calls, ['environment', 'allowed', 'statements', 'begin', 'lock', 'timeout', 'marker', 'existing', 'request', 'create', 'consume:12', 'commit', 'persisted']);
});

test('environment, invalid credentials and open configuration deny before database operations', async () => {
  const f = fixture({ allowed: false });
  await assert.rejects(f.run(), /Bootstrap experimental não autorizado/);
  assert.deepEqual(f.calls, ['environment', 'allowed']);
  const g = fixture();
  await assert.rejects(g.run({ ...input, role: 'administrator' }), /Credencial sintética inválida/);
  assert.deepEqual(g.calls, ['environment', 'allowed']);
  const h = fixture();
  h.payload.config.admin.disable = false;
  await assert.rejects(h.run(), /Fronteira nativa/);
  assert.deepEqual(h.calls, ['environment', 'allowed']);
});

test('consumed marker, replaced handle and uncertain persistence cannot report success', async () => {
  const closed = fixture({ consumed: true });
  await assert.rejects(closed.run(), BootstrapClosed);
  assert.equal(closed.calls.at(-1), 'rollback');
  assert.ok(!closed.calls.includes('create'));
  const replaced = fixture({ replace: true });
  await assert.rejects(replaced.run(), /Transação obrigatória encerrada/);
  assert.equal(replaced.calls.at(-1), 'create');
  const uncertain = fixture({ persisted: false });
  await assert.rejects(uncertain.run(), /Commit do bootstrap não confirmado/);
  assert.equal(uncertain.calls.at(-1), 'persisted');
  assert.equal(uncertain.calls.filter((call) => call === 'begin').length, 1);
});
