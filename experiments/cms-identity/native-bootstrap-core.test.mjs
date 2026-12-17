import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BootstrapClosed,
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
