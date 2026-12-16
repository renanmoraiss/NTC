import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createMfaFenceAuthority,
  createMfaRecoveryAuthority,
  createMfaUsageAuthority,
} from './authority.mts';

function fixture(fault) {
  const token = randomUUID();
  const old = randomUUID();
  const missing = randomUUID();
  const fresh = randomUUID();
  const history = [
    { version: 1, keyId: old },
    { version: 2, keyId: missing },
  ];
  const inventory = [{ version: 1, keyId: old, state: 'active' }];
  const events = [];
  let sessions = 0;
  let provisions = 0;
  const connect = async () => {
    const id = ++sessions;
    return {
      async query(sql, args = []) {
        events.push(id + ':' + sql);
        if (sql.includes('AS floor')) {
          assert.deepEqual(args, [token]);
          return { rows: fault === 'stale' && id === 2 ? [] : [{ floor: 2 }] };
        }
        if (sql.includes('ORDER BY version')) return { rows: history };
        if (sql.includes('authority.stage')) {
          assert.deepEqual(args, [token, fresh]);
          return { rows: [{ version: 3 }] };
        }
        if (sql.includes('authority.claim')) return { rows: [{ token }] };
        if (sql.includes('authority.reserve_use')) {
          assert.deepEqual(args, ['3', fresh]);
          return { rows: [{ ordinal: fault === 'ordinal' ? '0' : '1' }] };
        }
        if (sql.includes('authority.activate')) assert.deepEqual(args, [token, '3', fresh]);
        if (sql === 'COMMIT') {
          if (fault === id + ':loss') throw new Error('private diagnostic');
          return { command: fault === id + ':tag' ? 'ROLLBACK' : 'COMMIT' };
        }
        return { rows: [{}] };
      },
      release(discard) {
        events.push(id + ':release:' + discard);
        if (fault === id + ':release') throw new Error('private diagnostic');
      },
    };
  };
  const recovery = createMfaRecoveryAuthority({
    connect,
    provisionKey: async (request) => {
      assert.deepEqual(request, { version: 3 });
      assert.ok(Object.isFrozen(request));
      events.push('provision');
      provisions += 1;
      if (fault === 'provider') throw new Error('private diagnostic');
      return fresh;
    },
  });
  const authority = {
    ...recovery,
    ...createMfaFenceAuthority({ connect }),
    ...createMfaUsageAuthority({ connect }),
  };
  return { authority, token, fresh, inventory, events, provisions: () => provisions };
}

test('estágio valida inventário e provisiona somente após commit confirmado', async () => {
  const f = fixture();
  const plan = await f.authority.stage(f.token, f.inventory);
  assert.deepEqual(plan, { floor: 2, version: 3, keyId: f.fresh });
  assert.ok(f.events.indexOf('1:release:false') < f.events.indexOf('provision'));
  assert.ok(f.events.indexOf('provision') < f.events.indexOf('2:COMMIT'));
  assert.equal(f.provisions(), 1);
});

for (const fault of ['1:loss', '1:tag', '1:release', 'stale', 'provider', '2:loss', '2:tag']) {
  test('estágio indisponível sem retry: ' + fault, async () => {
    const f = fixture(fault);
    await assert.rejects(
      f.authority.stage(f.token, f.inventory),
      /^Error: Autoridade MFA indisponível\.$/,
    );
    assert.equal(f.provisions(), fault.startsWith('1:') ? 0 : 1);
  });
}

test('inventário desconhecido não provisiona material', async () => {
  const f = fixture();
  f.inventory[0].keyId = randomUUID();
  await assert.rejects(f.authority.stage(f.token, f.inventory));
  assert.equal(f.provisions(), 0);
  assert.ok(f.events.includes('1:ROLLBACK'));
});

test('inventário malformado ou duplicado não acessa banco', async () => {
  const f = fixture();
  const invalid = [
    null,
    [...f.inventory, ...f.inventory],
    [{ ...f.inventory[0], state: 'decrypt_only' }],
  ];
  for (const inventory of invalid) {
    await assert.rejects(f.authority.stage(f.token, inventory));
  }
  assert.deepEqual(f.events, []);
});

test('claim, activate, fence e reserva confirmam commits separados', async () => {
  const f = fixture();
  assert.equal(await f.authority.claim(), f.token);
  await f.authority.activate(f.token, { version: 3, keyId: f.fresh });
  assert.equal(await f.authority.reserveUse({ keyVersion: 3, keyId: f.fresh }), '1');
  await f.authority.fence();
  assert.equal(f.events.filter((event) => event.endsWith(':COMMIT')).length, 4);
});

for (const fault of ['1:loss', '1:tag', '1:release', 'ordinal']) {
  test('não retorna orçamento com confirmação inválida: ' + fault, async () => {
    const f = fixture(fault);
    await assert.rejects(f.authority.reserveUse({ keyVersion: 3, keyId: f.fresh }));
    assert.equal(f.events.filter((event) => event.includes('authority.reserve_use')).length, 1);
  });
}

test('ativação com commit incerto não retorna sucesso', async () => {
  const f = fixture('1:loss');
  await assert.rejects(f.authority.activate(f.token, { version: 3, keyId: f.fresh }));
  assert.ok(f.events.includes('1:release:true'));
});

test('capacidades Node expõem somente os métodos de sua responsabilidade', () => {
  const connect = () => {
    throw new Error('Não deve conectar.');
  };
  const recovery = createMfaRecoveryAuthority({ connect });
  const fence = createMfaFenceAuthority({ connect });
  const usage = createMfaUsageAuthority({ connect });
  assert.deepEqual(Object.keys(recovery).sort(), ['activate', 'claim', 'stage']);
  assert.deepEqual(Object.keys(fence), ['fence']);
  assert.deepEqual(Object.keys(usage), ['reserveUse']);
  assert.ok([recovery, fence, usage].every(Object.isFrozen));
});

test('nega registros de inventário, evidência e vínculo que sejam arrays ou funções', async () => {
  const f = fixture();
  for (const make of [value => Object.assign([], value), value => Object.assign(() => {}, value)]) {
    await assert.rejects(f.authority.stage(f.token, [make(f.inventory[0])]));
    await assert.rejects(f.authority.activate(f.token, make({ version: 3, keyId: f.fresh })));
    await assert.rejects(f.authority.reserveUse(make({ keyVersion: 3, keyId: f.fresh })));
  }
  assert.deepEqual(f.events, []);
});

test('respostas SQL ambíguas ou não estruturadas impedem provisionamento', async () => {
  for (const rows of [[], [null], [[], []], [Object.assign([], { floor: 0 })], [{ floor: '0' }]]) {
    let provisions = 0;
    const releases = [];
    const authority = createMfaRecoveryAuthority({
      connect: async () => ({ async query(sql) { return sql.includes('AS floor') ? { rows } : { command: 'COMMIT' }; }, release(discard) { releases.push(discard); } }),
      provisionKey: async () => { provisions++; return randomUUID(); },
    });
    await assert.rejects(authority.stage(randomUUID(), []));
    assert.equal(provisions, 0);
    assert.deepEqual(releases, [true]);
  }
});
