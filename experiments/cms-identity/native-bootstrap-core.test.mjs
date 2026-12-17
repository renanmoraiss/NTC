import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BootstrapClosed,
  createBootstrapPorts,
  readBootstrapInput,
  requireBootstrapConfig,
  runBootstrapCore,
} from './native-bootstrap-core.mts';

const input = { email: 'fixture@example.invalid', password: 'a'.repeat(64) };
function fixture() {
  const calls = [];
  const ports = {
    begin: async () => { calls.push('begin'); return 1; },
    lockTimeout: async (id) => { assert.equal(id, 1); calls.push('lock'); },
    statementTimeout: async (id) => { assert.equal(id, 1); calls.push('timeout'); },
    marker: async () => { calls.push('marker'); return { rows: [{ consumed: false }] }; },
    existing: async () => { calls.push('existing'); return { rows: [{ present: false }] }; },
    create: async (id, data) => {
      calls.push('create');
      assert.deepEqual(data, input);
      return { id: 12, transactionID: id };
    },
    consume: async (id, administratorID) => {
      assert.equal(id, 1);
      assert.equal(administratorID, 12);
      calls.push('consume');
      return { rowCount: 1 };
    },
    commit: async () => { calls.push('commit'); },
    rollback: async () => { calls.push('rollback'); },
    persisted: async (id, email) => {
      assert.equal(id, 12);
      assert.equal(email, input.email);
      calls.push('persisted');
      return { rows: [{ administrator_id: id }] };
    },
  };
  return { calls, ports };
}

test('synthetic credentials and closed fixture configuration are required', () => {
  assert.deepEqual(readBootstrapInput(input), input);
  for (const value of [null, {}, { ...input, email: 'real@example.org' }, { ...input, role: 'administrator' }, { ...input, password: 'short' }]) {
    assert.throws(() => readBootstrapInput(value), /Credencial sintética inválida/);
  }
  const config = { connectionString: 'fixture', adminDisabled: true, graphQLDisabled: true, endpoints: false, verify: true, useSessions: true };
  requireBootstrapConfig(config, 'fixture');
  for (const change of [{ connectionString: 'other' }, { adminDisabled: false }, { graphQLDisabled: false }, { endpoints: [] }, { verify: false }, { useSessions: false }]) {
    assert.throws(() => requireBootstrapConfig({ ...config, ...change }, 'fixture'), /Fronteira nativa/);
  }
});

test('locks marker before creation and independently confirms commit', async () => {
  const f = fixture();
  assert.deepEqual(await runBootstrapCore(input, f.ports), { id: 12 });
  assert.deepEqual(f.calls, ['begin', 'lock', 'timeout', 'marker', 'existing', 'create', 'consume', 'commit', 'persisted']);
});

test('consumed, missing or malformed marker and existing users prevent creation', async () => {
  for (const rows of [[], [null], [{ consumed: true }], [{ consumed: 'false' }], [{ consumed: false }, { consumed: false }]]) {
    const f = fixture();
    f.ports.marker = async () => ({ rows });
    await assert.rejects(runBootstrapCore(input, f.ports), BootstrapClosed);
    assert.ok(!f.calls.includes('create'));
    assert.equal(f.calls.at(-1), 'rollback');
  }
  const f = fixture();
  f.ports.existing = async () => ({ rows: [{ present: true }] });
  await assert.rejects(runBootstrapCore(input, f.ports), BootstrapClosed);
  assert.ok(!f.calls.includes('create'));
});

test('invalid identities, changed transaction and failed consumption roll back', async () => {
  for (const change of [{ create: async () => ({ id: 0, transactionID: 1 }) }, { create: async () => ({ id: 12, transactionID: 2 }) }, { consume: async () => ({ rowCount: 0 }) }]) {
    const f = fixture();
    await assert.rejects(runBootstrapCore(input, { ...f.ports, ...change }));
    assert.equal(f.calls.at(-1), 'rollback');
    assert.ok(!f.calls.includes('commit'));
  }
});

test('unavailable and uncertain transactions never report success or retry', async () => {
  const unavailable = fixture();
  unavailable.ports.begin = async () => null;
  await assert.rejects(runBootstrapCore(input, unavailable.ports), /indisponível/);
  assert.deepEqual(unavailable.calls, []);
  const uncertain = fixture();
  uncertain.ports.persisted = async () => ({ rows: [] });
  await assert.rejects(runBootstrapCore(input, uncertain.ports), /Commit do bootstrap não confirmado/);
  assert.equal(uncertain.calls.filter((call) => call === 'begin').length, 1);
  assert.ok(!uncertain.calls.includes('rollback'));
});

function adapterFixture(stage) {
  const calls = [];
  const handle = {};
  const sessions = { 1: { db: handle } };
  const replace = () => { sessions[1] = { db: {} }; };
  const db = {
    sessions,
    async beginTransaction(options) {
      assert.deepEqual(options, { isolationLevel: 'read committed' });
      calls.push('begin');
      return 1;
    },
    async execute({ db, sql }) {
      assert.equal(db, handle);
      calls.push(sql);
      if (sql === 'existing' && stage === 'before-request') replace();
      if (sql === 'consume:12' && stage === 'before-commit') replace();
      if (sql === 'marker') return { rows: [{ consumed: false }], rowCount: 1 };
      if (sql === 'existing') return { rows: [{ present: false }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    async commitTransaction(id) {
      assert.equal(id, 1);
      calls.push('commit');
      if (stage === 'commit-failure') throw new Error('commit failed');
      delete sessions[1];
    },
    async rollbackTransaction(id) {
      assert.equal(id, 1);
      assert.equal(sessions[id]?.db, handle);
      calls.push('rollback');
    },
  };
  const ports = createBootstrapPorts(db, {
    lockTimeout: 'lock', statementTimeout: 'timeout', marker: 'marker', existing: 'existing',
    consume: (id) => 'consume:' + id,
  }, async (id) => {
    calls.push('request');
    if (stage === 'during-request') replace();
    return { transactionID: stage === 'wrong-request' ? 2 : id };
  }, async (req, credentials) => {
    assert.equal(req.transactionID, 1);
    assert.deepEqual(credentials, input);
    calls.push('create');
    if (stage === 'during-create') replace();
    if (stage === 'create-failure') throw new Error('create failed');
    return { id: 12 };
  }, async (id, email) => {
    assert.equal(id, 12);
    assert.equal(email, input.email);
    assert.equal(sessions[1], undefined);
    calls.push('persisted');
    return { rows: [{ administrator_id: id }], rowCount: 1 };
  });
  return { calls, ports };
}

test('adapter ports use one handle and independently read only after commit', async () => {
  const { calls, ports } = adapterFixture();
  assert.deepEqual(await runBootstrapCore(input, ports), { id: 12 });
  assert.deepEqual(calls, ['begin', 'lock', 'timeout', 'marker', 'existing', 'request', 'create', 'consume:12', 'commit', 'persisted']);
});

test('adapter refuses a replacement handle before and after user creation or before commit', async () => {
  for (const [stage, last] of [['before-request', 'existing'], ['during-request', 'request'], ['during-create', 'create'], ['before-commit', 'consume:12']]) {
    const { calls, ports } = adapterFixture(stage);
    await assert.rejects(runBootstrapCore(input, ports), /Transação obrigatória encerrada/);
    assert.equal(calls.at(-1), last);
    assert.ok(!calls.includes('rollback'));
    assert.ok(!calls.includes('commit'));
    assert.ok(!calls.includes('persisted'));
  }
});

test('adapter rolls back the owned handle on request, creation or commit failure', async () => {
  for (const stage of ['wrong-request', 'create-failure', 'commit-failure']) {
    const { calls, ports } = adapterFixture(stage);
    await assert.rejects(runBootstrapCore(input, ports));
    assert.equal(calls.at(-1), 'rollback');
    assert.ok(!calls.includes('persisted'));
    if (stage === 'wrong-request') assert.ok(!calls.includes('create'));
  }
});
