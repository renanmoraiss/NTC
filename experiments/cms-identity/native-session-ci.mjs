import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, getPayload } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mjs';
import { changeNativeAccount } from './native-account-transactions.mjs';
import {
  inspectNativeSession,
  loginNativeSession,
  logoutNativeSession,
  SessionDenied,
} from './native-session-transactions.mjs';
import { describeNativeFailure } from './native-auth-diagnostics.mjs';

if (
  process.argv.length !== 2 ||
  process.env.CI !== 'true' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.RUNNER_OS !== 'Linux' ||
  process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
  process.env.VERCEL ||
  !/^ci-[a-f0-9]{32}$/.test(process.env.NTC_CMS_PERSISTENCE_LABEL ?? '')
) {
  throw new Error('Prova de sessões exclusiva do CI hospedado.');
}

const { connectionString } = readProbeEnvironment();
const secret = randomBytes(32).toString('hex');
const instances = [];
let stage = 'inicialização';

async function open(key) {
  const payload = await getPayload({
    key,
    config: buildConfig({
      ...createNativeIdentityBoundary(),
      secret,
      telemetry: false,
      logger: { options: { level: 'silent' } },
      typescript: { autoGenerate: false },
      db: postgresAdapter({
        pool: { connectionString, max: 4, connectionTimeoutMillis: 5000 },
        push: false,
        disableCreateDatabase: true,
      }),
    }),
  });
  instances.push(payload);
  return payload;
}

async function fixture(payload, prefix, role) {
  const credentials = {
    email: prefix + '@example.invalid',
    password: randomBytes(32).toString('hex'),
  };
  const created = await payload.create({
    collection: 'users',
    data: { ...credentials, role, status: 'active' },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const stored = await payload.findByID({
    collection: 'users',
    id: created.id,
    overrideAccess: true,
    showHiddenFields: true,
  });
  const verification = { collection: 'users', token: stored._verificationToken };
  assert.equal(await payload.verifyEmail(verification), true);
  return { id: created.id, credentials };
}

async function countSessions(payload, id) {
  const query = 'SELECT count(*)::int AS n FROM public.users_sessions WHERE _parent_id = $1';
  const result = await payload.db.pool.query(query, [id]);
  return result.rows[0].n;
}

async function waitBlocked(holder, count) {
  for (let i = 0; i < 30; i += 1) {
    await holder.query('SELECT pg_stat_clear_snapshot()');
    const result = await holder.query(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() ' +
        "AND wait_event_type = 'Lock' AND query ILIKE '%ntc_identity_bootstrap%FOR UPDATE%'",
    );
    if (result.rows[0].n >= count) return;
    await delay(50);
  }
  throw new Error('Disputa PostgreSQL não observada.');
}

// Impor espera real em dois pools; não inferir concorrência só por Promise.all.
async function race(payload, first, second) {
  const holder = await payload.db.pool.connect();
  const tasks = [];
  let observationError;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT singleton FROM public.ntc_identity_bootstrap FOR UPDATE');
    tasks.push(Promise.allSettled([first()]));
    await waitBlocked(holder, 1);
    tasks.push(Promise.allSettled([second()]));
    await waitBlocked(holder, 2);
  } catch (error) {
    observationError = error;
  } finally {
    try {
      await holder.query('ROLLBACK');
    } finally {
      holder.release();
    }
  }
  const results = await Promise.all(tasks);
  if (observationError) throw observationError;
  return results.flat();
}

try {
  const a = await open('session-a');
  const b = await open('session-b');
  assert.notEqual(a.db.pool, b.db.pool);
  assert.equal((await a.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const administrator = await fixture(a, 'session-admin-ci', 'administrator');
  const editor = await fixture(a, 'session-editor-ci', 'editor');
  const change = (field, value) => {
    const input = { actorId: administrator.id, targetId: editor.id, field, value };
    return changeNativeAccount(b, input);
  };

  stage = 'credenciais e contador de falhas';
  const wrong = { ...editor.credentials, password: randomBytes(32).toString('hex') };
  await assert.rejects(loginNativeSession(a, wrong), { name: 'AuthenticationError' });
  const attemptsSQL = 'SELECT login_attempts::int AS n FROM public.users WHERE id = $1';
  const attempts = await b.db.pool.query(attemptsSQL, [editor.id]);
  assert.equal(attempts.rows[0].n, 1);
  const first = await loginNativeSession(a, editor.credentials);
  const second = await loginNativeSession(b, editor.credentials);
  const expected = { id: editor.id, role: 'editor', assurance: 'password' };
  assert.deepEqual(await inspectNativeSession(b, first.token), expected);
  assert.deepEqual(await inspectNativeSession(a, second.token), expected);
  assert.equal(await countSessions(a, editor.id), 2);
  assert.equal(await inspectNativeSession(a, 'invalid'), null);
  await assert.rejects(logoutNativeSession(a, 'invalid'), SessionDenied);
  console.log('OK: login nativo, contador persistido e duas sessões independentes.');

  stage = 'login e logout concorrentes';
  const [issued, removed] = await race(
    a,
    () => loginNativeSession(a, editor.credentials),
    () => logoutNativeSession(b, first.token),
  );
  assert.equal(issued.status, 'fulfilled');
  assert.equal(removed.status, 'fulfilled');
  assert.equal(await inspectNativeSession(a, first.token), null);
  assert.deepEqual(await inspectNativeSession(a, second.token), expected);
  assert.deepEqual(await inspectNativeSession(b, issued.value.token), expected);
  assert.equal(await countSessions(a, editor.id), 2);
  console.log('OK: login e logout disputaram lock sem perder ou ressuscitar sessões.');

  stage = 'login e suspensão concorrentes';
  const [loginRace, suspension] = await race(
    a,
    () => loginNativeSession(a, editor.credentials),
    () => change('status', 'suspended'),
  );
  assert.equal(suspension.status, 'fulfilled');
  if (loginRace.status === 'fulfilled') {
    assert.equal(await inspectNativeSession(b, loginRace.value.token), null);
  } else {
    assert.ok(loginRace.reason instanceof SessionDenied);
  }
  assert.equal(await countSessions(a, editor.id), 0);
  assert.equal(await inspectNativeSession(b, second.token), null);
  assert.equal(await inspectNativeSession(b, issued.value.token), null);
  await assert.rejects(logoutNativeSession(a, second.token), SessionDenied);

  stage = '50 logins de suspenso';
  const calls = Array.from({ length: 50 }, (_, i) => {
    return loginNativeSession(i % 2 ? a : b, editor.credentials);
  });
  const denied = await Promise.allSettled(calls);
  assert.equal(denied.length, 50);
  for (const result of denied) {
    assert.equal(result.status, 'rejected');
    assert.ok(result.reason instanceof SessionDenied);
  }
  assert.equal(await countSessions(a, editor.id), 0);
  console.log('OK: suspensão concorrente e 50 logins recusados; zero sessões.');

  stage = 'reativação e alteração de papel';
  await change('status', 'active');
  const oldRole = await loginNativeSession(a, editor.credentials);
  const [roleChange, newLogin] = await race(
    a,
    () => change('role', 'author'),
    () => loginNativeSession(a, editor.credentials),
  );
  assert.equal(roleChange.status, 'fulfilled');
  assert.equal(await inspectNativeSession(b, oldRole.token), null);
  const author = { id: editor.id, role: 'author', assurance: 'password' };
  // Não pressupor ordem FIFO do PostgreSQL: o token concorrente ou foi
  // revogado ou pertence a uma sessão criada já sob o novo papel.
  if (newLogin.status === 'fulfilled') {
    const observed = await inspectNativeSession(b, newLogin.value.token);
    if (observed) {
      assert.deepEqual(observed, author);
      assert.equal(await logoutNativeSession(b, newLogin.value.token), true);
    }
  } else {
    assert.ok(newLogin.reason instanceof SessionDenied);
  }
  assert.equal(await countSessions(a, editor.id), 0);
  const current = await loginNativeSession(a, editor.credentials);
  assert.deepEqual(await inspectNativeSession(b, current.token), author);
  assert.equal(await countSessions(a, editor.id), 1);
  assert.equal(await inspectNativeSession(a, second.token), null);
  console.log('OK: papel atualizado, nova sessão válida e JWTs anteriores recusados.');

  stage = 'expiração persistida';
  const expire = "UPDATE public.users_sessions SET expires_at = now() - interval '1 second'";
  await a.db.pool.query(expire + ' WHERE _parent_id = $1', [editor.id]);
  assert.equal(await inspectNativeSession(b, current.token), null);
  await assert.rejects(logoutNativeSession(b, current.token), SessionDenied);
  const renewed = await loginNativeSession(a, editor.credentials);
  assert.deepEqual(await inspectNativeSession(b, renewed.token), author);
  assert.equal(await countSessions(a, editor.id), 1);
  assert.equal(await logoutNativeSession(b, renewed.token), true);
  assert.equal(await inspectNativeSession(a, renewed.token), null);
  assert.equal(await countSessions(a, editor.id), 0);
  console.log('OK: expiração física, limpeza nativa e replay de logout recusado.');

  stage = 'limpeza';
  for (const item of [administrator, editor]) {
    await a.delete({ collection: 'users', id: item.id, overrideAccess: true });
  }
  assert.equal((await b.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  assert.equal(Object.keys(a.db.sessions).length, 0);
  assert.equal(Object.keys(b.db.sessions).length, 0);
} catch (error) {
  console.error('Falha na prova de sessões: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  const closed = await Promise.allSettled(instances.map((payload) => payload.destroy()));
  if (closed.some((result) => result.status === 'rejected')) {
    console.error('Falha no encerramento dos pools de sessões.');
    process.exitCode = 1;
  }
}
