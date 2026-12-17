import assert from 'node:assert/strict';
import { createSecretKey, randomBytes } from 'node:crypto';
import test from 'node:test';
import { accountLimit, accountScope, admitNativeHttp, originLimit } from './native-admission.mts';
import { auditSecurity, insertSecurityEvent, securityEvent } from './native-security-events.mts';

test('evento tem somente campos fechados e identificadores internos', () => {
  const event = securityEvent('recover', 'accepted', 1, 2);
  assert.equal(event.length, 5);
  assert.match(event[0], /^[0-9a-f-]{36}$/);
  assert.deepEqual(event.slice(1), ['recover', 'accepted', 1, 2]);
  assert.deepEqual(securityEvent('http.denial', 'denied').slice(1), [
    'http.denial',
    'denied',
    null,
    null,
  ]);
});

test('evento recusa ação, resultado e identificadores fora do contrato', () => {
  for (const args of [
    ['arbitrary', 'accepted'],
    ['login', 'arbitrary'],
    ['login', 'accepted', 'email@example.invalid'],
    ['login', 'accepted', 0],
    ['login', 'accepted', false],
    ['login', 'accepted', 1.5],
    ['login', 'accepted', 1, 2147483648],
  ]) {
    assert.throws(() => securityEvent(...args), /Evento de segurança inválido/);
  }
});

test('auditoria usa somente parâmetros e exige inserção confirmada', async () => {
  const calls = [];
  const client = {
    query: async (...args) => {
      calls.push(args);
      return { rowCount: 1 };
    },
  };
  await auditSecurity(client, 'logout', 'accepted', 1, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], insertSecurityEvent);
  assert.deepEqual(calls[0][1].slice(1), ['logout', 'accepted', 1, 1]);
  for (const rowCount of [0, null, 2]) {
    const failed = { query: async () => ({ rowCount }) };
    await assert.rejects(auditSecurity(failed, 'login', 'accepted'), /Auditoria não confirmada/);
  }
  await assert.rejects(
    auditSecurity(client, 'login', 'accepted', '1'),
    /Evento de segurança inválido/,
  );
  assert.equal(calls.length, 1);
});

test('escopo de conta normaliza caixa e espaços sem armazenar e-mail', () => {
  const key = createSecretKey(randomBytes(32));
  const first = accountScope(key, 'probe@example.invalid');
  assert.match(first, /^account:[0-9a-f]{64}$/);
  assert.equal(accountScope(key, ' PROBE@example.invalid '), first);
  assert.notEqual(accountScope(key, 'other@example.invalid'), first);
  assert.notEqual(accountScope(createSecretKey(randomBytes(32)), 'probe@example.invalid'), first);
});

test('escopo recusa chave inválida e entrada acima do limite', () => {
  const key = createSecretKey(randomBytes(32));
  assert.throws(() => accountScope(key, 'a'.repeat(255)));
  assert.throws(() => accountScope(key, null));
  assert.throws(() => accountScope(randomBytes(32), 'probe@example.invalid'));
  assert.throws(() => accountScope(createSecretKey(randomBytes(16)), 'probe@example.invalid'));
});

const windowId = '9007199254740993';
const emptyResult = { rowCount: 0, rows: [] };
const oneRow = (row) => ({ rowCount: 1, rows: [row] });

function admissionFixture(query) {
  const calls = [];
  const releases = [];
  const client = {
    async query(sql, values) {
      calls.push({ sql, values });
      return query(sql, values);
    },
    release(discard) {
      releases.push(discard);
    },
  };
  const payload = {
    db: {
      pool: {
        async connect() {
          return client;
        },
      },
    },
  };
  return { payload, calls, releases };
}

test('admissão preserva bigint textual, limites e eventos por origem e conta', async () => {
  const key = createSecretKey(randomBytes(32));
  const email = ' PROBE@example.invalid ';
  const scope = accountScope(key, email);
  const { payload, calls, releases } = admissionFixture((sql, values) => {
    if (sql.includes('AS window_id')) return oneRow({ window_id: windowId });
    if (sql.includes('RETURNING hits')) return oneRow({ hits: values[2] });
    if (sql === insertSecurityEvent) return oneRow({});
    return emptyResult;
  });
  assert.equal(await admitNativeHttp(payload, key, email), true);
  assert.deepEqual(
    calls.filter((call) => call.sql.includes('RETURNING hits')).map((call) => call.values),
    [
      ['loopback', windowId, originLimit],
      [scope, windowId, accountLimit],
    ],
  );
  assert.deepEqual(
    calls.filter((call) => call.sql === insertSecurityEvent).map((call) => call.values.slice(1)),
    [
      ['limit.origin', 'accepted', null, null],
      ['limit.account', 'accepted', null, null],
    ],
  );
  assert.deepEqual(calls.find((call) => call.sql.startsWith('DELETE FROM')).values, [windowId]);
  assert.equal(calls[0].sql, 'BEGIN');
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.deepEqual(releases, [false]);
});

test('admissão recusada por saturação confirma a transação e preserva os filtros', async () => {
  const key = createSecretKey(randomBytes(32));
  for (const limited of ['loopback', 'account']) {
    const { payload, calls, releases } = admissionFixture((sql, values) => {
      if (sql.includes('AS window_id')) return oneRow({ window_id: windowId });
      if (sql.includes('RETURNING hits') && values[0] === 'loopback' && limited === 'account') {
        return oneRow({ hits: 1 });
      }
      return emptyResult;
    });
    assert.equal(await admitNativeHttp(payload, key, 'probe@example.invalid'), false);
    assert.equal(
      calls.filter((call) => call.sql.includes('RETURNING hits')).length,
      limited === 'loopback' ? 1 : 2,
    );
    assert.equal(
      calls.some((call) => call.sql === insertSecurityEvent),
      false,
    );
    assert.equal(
      calls.some((call) => call.sql.startsWith('DELETE FROM')),
      limited === 'account',
    );
    assert.equal(calls.at(-1).sql, 'COMMIT');
    assert.deepEqual(releases, [false]);
  }
});

test('retornos SQL incompatíveis causam rollback sem registrar eventos', async () => {
  const key = createSecretKey(randomBytes(32));
  for (const [window, counter, error] of [
    [oneRow({ window_id: '1.5' }), emptyResult, /Janela de admissão incompatível/],
    [oneRow({ window_id: windowId }), oneRow({ hits: '1' }), /Contador de admissão incompatível/],
    [
      oneRow({ window_id: windowId }),
      oneRow({ hits: originLimit + 1 }),
      /Contador de admissão incompatível/,
    ],
  ]) {
    const { payload, calls, releases } = admissionFixture((sql) => {
      if (sql.includes('AS window_id')) return window;
      if (sql.includes('RETURNING hits')) return counter;
      return emptyResult;
    });
    await assert.rejects(admitNativeHttp(payload, key), error);
    assert.equal(calls.at(-1).sql, 'ROLLBACK');
    assert.equal(
      calls.some((call) => call.sql === insertSecurityEvent),
      false,
    );
    assert.deepEqual(releases, [false]);
  }
});

test('falhas no commit ou rollback descartam a conexão de admissão', async () => {
  const key = createSecretKey(randomBytes(32));
  const commit = admissionFixture((sql) => {
    if (sql.includes('AS window_id')) return oneRow({ window_id: windowId });
    if (sql === 'COMMIT') throw new Error('falha simulada no commit');
    return emptyResult;
  });
  await assert.rejects(admitNativeHttp(commit.payload, key), /Admissão não confirmada/);
  assert.equal(commit.calls.at(-1).sql, 'COMMIT');
  assert.deepEqual(commit.releases, [true]);

  const rollback = admissionFixture((sql) => {
    if (sql.includes('AS window_id')) throw new Error('falha simulada de consulta');
    if (sql === 'ROLLBACK') throw new Error('falha simulada no rollback');
    return emptyResult;
  });
  await assert.rejects(
    admitNativeHttp(rollback.payload, key),
    /Rollback de admissão não confirmado/,
  );
  assert.equal(rollback.calls.at(-1).sql, 'ROLLBACK');
  assert.deepEqual(rollback.releases, [true]);
});
