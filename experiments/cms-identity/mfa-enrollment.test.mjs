import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createLocalMfaSealer, enrollMfa } from './mfa-enrollment.mts';
import { openTotpSecret } from './totp-envelope.mts';

function fixture() {
  const context = { accountId: randomUUID(), factorId: randomUUID(), securityVersion: 1n };
  const keyId = randomUUID();
  const key = randomBytes(32);
  const originalKey = Buffer.from(key);
  const secret = randomBytes(20);
  const events = [];
  const releases = [];
  const faults = new Set();
  let connections = 0;
  let reserved;
  let published;
  let providerInput;
  const localSeal = createLocalMfaSealer(async (id, version) => {
    assert.equal(id, keyId);
    assert.equal(version, 1);
    if (faults.has('provider')) throw new Error('diagnóstico privado');
    return { keyId: faults.has('identity') ? randomUUID() : keyId, keyVersion: 1, key };
  });
  const dependencies = {
    async connect() {
      const id = ++connections;
      return {
        async query(sql, values = []) {
          events.push(id + ':' + sql);
          if (faults.has(id + ':' + sql)) throw new Error('diagnóstico privado');
          if (sql.includes('reserve_mfa_enrollment')) {
            reserved = values;
            return { rows: [{ key_version: 1, key_id: keyId, ordinal: '1' }] };
          }
          if (sql.includes('publish_mfa_enrollment')) {
            published = values;
            return { rows: [{ id: context.factorId }] };
          }
          if (sql === 'COMMIT') {
            return { command: faults.has(id + ':tag') ? 'ROLLBACK' : 'COMMIT' };
          }
          return { rows: [] };
        },
        release(discard) {
          releases.push(discard);
          if (faults.has(id + ':release')) throw new Error('diagnóstico privado');
        },
      };
    },
    async seal(binding, input) {
      events.push('provider');
      providerInput = input;
      const envelope = await localSeal(binding, input);
      if (faults.has('envelope')) return { ...envelope, nonce: Buffer.alloc(1) };
      return envelope;
    },
  };
  return {
    dependencies,
    context,
    secret,
    key,
    originalKey,
    events,
    releases,
    faults,
    reserved: () => reserved,
    published: () => published,
    providerInput: () => providerInput,
  };
}

test('reserva confirmada precede cifragem e publicação em transação separada', async () => {
  const f = fixture();
  assert.equal(await enrollMfa(f.dependencies, f.context, f.secret), f.context.factorId);
  assert.ok(f.events.indexOf('1:COMMIT') < f.events.indexOf('provider'));
  assert.ok(
    f.events.indexOf('provider') < f.events.indexOf('2:BEGIN ISOLATION LEVEL READ COMMITTED'),
  );
  assert.equal(f.events.filter((event) => event === 'provider').length, 1);
  assert.equal(
    f.events.filter((event) => event.endsWith("SET LOCAL synchronous_commit = 'on'")).length,
    2,
  );
  assert.deepEqual(f.releases, [false, false]);
  const args = f.published();
  assert.equal(args.length, 9);
  assert.deepEqual(args.slice(0, 4), f.reserved());
  const opened = openTotpSecret(
    { nonce: args[6], ciphertext: args[7], authTag: args[8] },
    f.originalKey,
    { ...f.context, keyVersion: 1 },
  );
  assert.deepEqual(opened, f.secret);
  opened.fill(0);
  assert.ok(f.key.every((byte) => byte === 0));
  assert.ok(f.providerInput().every((byte) => byte === 0));
});

for (const fault of ['1:COMMIT', '1:tag', '1:release', 'provider', 'identity', 'envelope']) {
  test('nega publicação após falha de ' + fault, async () => {
    const f = fixture();
    f.faults.add(fault);
    await assert.rejects(
      enrollMfa(f.dependencies, f.context, f.secret),
      /^Error: Inscrição MFA indisponível\.$/,
    );
    assert.equal(f.published(), undefined);
    assert.ok(!f.events.some((event) => event.startsWith('2:')));
    if (fault.startsWith('1:')) assert.ok(!f.events.includes('provider'));
    else assert.ok(f.providerInput().every((byte) => byte === 0));
    if (fault === 'identity' || fault === 'envelope') {
      assert.ok(f.key.every((byte) => byte === 0));
    }
    if (fault === '1:COMMIT' || fault === '1:tag') assert.deepEqual(f.releases, [true]);
  });
}

for (const fault of ['2:COMMIT', '2:tag']) {
  test('commit de publicação não confirmado: ' + fault, async () => {
    const f = fixture();
    f.faults.add(fault);
    await assert.rejects(enrollMfa(f.dependencies, f.context, f.secret));
    assert.deepEqual(f.releases, [false, true]);
    assert.equal(f.events.filter((event) => event === '2:COMMIT').length, 1);
    assert.equal(f.events.filter((event) => event === 'provider').length, 1);
    assert.ok(f.key.every((byte) => byte === 0));
  });
}

test('contexto inválido não reserva nem consulta provedor', async () => {
  const f = fixture();
  await assert.rejects(enrollMfa(f.dependencies, { ...f.context, securityVersion: 0n }, f.secret));
  await assert.rejects(enrollMfa(f.dependencies, f.context, Buffer.alloc(19)));
  assert.deepEqual(f.events, []);
});

test('reserva malformada ou ambígua não alcança o provedor', async () => {
  for (const rows of [[], [null], [{}, {}], ...[0, '1', 2147483648].map(key_version => [{ key_version, key_id: randomUUID(), ordinal: '1' }]), ...['0', '01', '1048577', 1].map(ordinal => [{ key_version: 1, key_id: randomUUID(), ordinal }])]) {
    const f = fixture();
    const connect = f.dependencies.connect;
    f.dependencies.connect = async () => {
      const client = await connect();
      return { ...client, async query(sql, args) {
        const result = await client.query(sql, args);
        return sql.includes('reserve_mfa_enrollment') ? { rows } : result;
      } };
    };
    await assert.rejects(enrollMfa(f.dependencies, f.context, f.secret));
    assert.ok(!f.events.includes('provider'));
    assert.deepEqual(f.releases, [true]);
  }
});

test('envelope do provedor exige identidade, versão e buffers válidos', async () => {
  for (const patch of [null, { keyId: randomUUID() }, { keyVersion: '1' }, { ciphertext: Buffer.alloc(19) }, { authTag: Buffer.alloc(15) }]) {
    const f = fixture();
    const seal = f.dependencies.seal;
    f.dependencies.seal = async (binding, input) => {
      const envelope = await seal(binding, input);
      return patch === null ? null : { ...envelope, ...patch };
    };
    await assert.rejects(enrollMfa(f.dependencies, f.context, f.secret));
    assert.equal(f.published(), undefined);
    assert.deepEqual(f.providerInput(), Buffer.alloc(20));
    assert.deepEqual(f.releases, [false]);
  }
});

test('identidade de publicação divergente causa rollback sem repetir a cifragem', async () => {
  const f = fixture();
  const connect = f.dependencies.connect;
  f.dependencies.connect = async () => {
    const client = await connect();
    return { ...client, async query(sql, args) {
      const result = await client.query(sql, args);
      return sql.includes('publish_mfa_enrollment') ? { rows: [{ id: randomUUID() }] } : result;
    } };
  };
  await assert.rejects(enrollMfa(f.dependencies, f.context, f.secret));
  assert.equal(f.events.filter(event => event === 'provider').length, 1);
  assert.equal(f.events.at(-1), '2:ROLLBACK');
  assert.deepEqual(f.releases, [false, true]);
  assert.deepEqual(f.providerInput(), Buffer.alloc(20));
});
