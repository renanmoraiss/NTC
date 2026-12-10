import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createExperimentalRecoveryAuthority,
  reconcileMfaKeys,
} from './mfa-key-reconciliation.mjs';

function issue(authority, inventory = []) {
  const token = authority.claim();
  const plan = authority.stage(token, inventory);
  authority.activate(token, plan);
  return plan;
}

const row = (plan, state = 'active') => ({ version: plan.version, keyId: plan.keyId, state });
const binding = (plan) => ({
  accountId: randomUUID(),
  factorId: randomUUID(),
  keyVersion: plan.version,
  keyId: plan.keyId,
});

function fixture(fault) {
  const authority = createExperimentalRecoveryAuthority();
  const old = issue(authority);
  authority.fence();
  const lost = issue(authority, [row(old)]);
  authority.fence();
  const events = [];
  let connections = 0;
  let candidate;
  const connect = async () => {
    const id = ++connections;
    return {
      async query(sql, values = []) {
        events.push(id + ':' + sql);
        if (sql.includes('begin_mfa_key_recovery')) return { rows: [{ epoch: '1' }] };
        if (sql.includes('ORDER BY version')) return { rows: [row(old)] };
        if (sql.includes('complete_mfa_key_recovery')) {
          assert.deepEqual(values.slice(0, 2), ['1', '2']);
          candidate = { version: 3, keyId: values[2] };
          return { rows: [{ version: candidate.version }] };
        }
        if (sql.includes('JOIN ntc_identity.mfa_key_recoveries')) {
          return { rows: fault === 'evidence' ? [] : [candidate] };
        }
        if (sql === 'COMMIT') {
          if (fault === id + ':loss') throw new Error('diagnóstico privado');
          return { command: fault === id + ':tag' ? 'ROLLBACK' : 'COMMIT' };
        }
        return { rows: [] };
      },
      release() {
        if (fault === id + ':release') throw new Error('diagnóstico privado');
      },
    };
  };
  return { authority, connect, old, lost, events };
}

test('reconcilia snapshot anterior sem reutilizar versão ou chave', async () => {
  const f = fixture();
  const plan = await reconcileMfaKeys(f);
  assert.equal(plan.version, 3);
  assert.notEqual(plan.keyId, f.old.keyId);
  assert.notEqual(plan.keyId, f.lost.keyId);
  assert.deepEqual(f.authority.status(), { highWater: 3, active: 3, pending: false });
  assert.deepEqual(
    f.events.filter((event) => event.endsWith(':COMMIT')),
    ['1:COMMIT', '2:COMMIT', '3:COMMIT'],
  );
  const context = binding(plan);
  const secret = randomBytes(20);
  const envelope = f.authority.seal(context, secret);
  assert.deepEqual(f.authority.open(context, envelope), secret);
  assert.throws(() => f.authority.seal(binding(f.old), secret));
  assert.throws(() => f.authority.seal(binding(f.lost), secret));
});

test('barreira externa impede cifragem e preserva leitura de envelope antigo', () => {
  const authority = createExperimentalRecoveryAuthority();
  const old = issue(authority);
  const context = binding(old);
  const secret = randomBytes(20);
  const envelope = authority.seal(context, secret);
  authority.fence();
  assert.throws(() => authority.seal(context, secret));
  assert.deepEqual(authority.open(context, envelope), secret);
  issue(authority, [row(old)]);
  assert.throws(() => authority.seal(context, secret));
  assert.deepEqual(authority.open(context, envelope), secret);
});

for (const fault of ['1:loss', '2:loss', '2:tag', '2:release', 'evidence', '3:loss']) {
  test('mantém provedor bloqueado após ' + fault, async () => {
    const f = fixture(fault);
    await assert.rejects(reconcileMfaKeys(f), /^Error: Reconciliação MFA indisponível\.$/);
    assert.equal(f.authority.status().active, null);
    assert.throws(() => f.authority.claim());
    assert.throws(() => f.authority.seal(binding(f.old), randomBytes(20)));
    if (fault !== '1:loss') assert.equal(f.authority.status().highWater, 3);
  });
}

test('inventário desconhecido, identidade ausente e duplicidade são recusados', () => {
  const authority = createExperimentalRecoveryAuthority();
  const old = issue(authority);
  const invalid = [
    [{ ...row(old), keyId: randomUUID() }],
    [{ version: 2, state: 'active' }],
    [row(old), row(old)],
    [row(old, 'decrypt_only')],
  ];
  for (const inventory of invalid) {
    authority.fence();
    const token = authority.claim();
    assert.throws(() => authority.stage(token, inventory));
    assert.equal(authority.status().active, null);
    assert.equal(authority.status().highWater, 1);
  }
});

test('nova barreira invalida tentativa antiga e não recupera versão abandonada', () => {
  const authority = createExperimentalRecoveryAuthority();
  const old = issue(authority);
  authority.fence();
  const first = authority.claim();
  const abandoned = authority.stage(first, [row(old)]);
  assert.throws(() => authority.claim());
  authority.fence();
  assert.throws(() => authority.activate(first, abandoned));
  const next = issue(authority, [row(old)]);
  assert.equal(next.version, 3);
  assert.notEqual(next.keyId, abandoned.keyId);
});
