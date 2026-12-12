import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { generateSync, ScureBase32Plugin } from 'otplib';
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
import { createNativeTotpService } from './native-totp-enrollment.mjs';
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
  throw new Error('Prova TOTP exclusiva do CI hospedado.');
}

const { connectionString } = readProbeEnvironment();
const secret = randomBytes(32).toString('hex');
const key = createSecretKey(randomBytes(32));
const context = { key, keyId: 'totp-ci', scope: randomUUID() };
const instances = [];
let stage = 'inicialização';

async function open(instance) {
  const payload = await getPayload({
    key: instance,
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

async function state(payload, id) {
  const result = await payload.db.pool.query(
    'SELECT * FROM public.ntc_native_totp WHERE account_id = $1',
    [id],
  );
  return result.rows[0];
}

async function epoch(payload) {
  const query = 'SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch';
  const result = await payload.db.pool.query(query);
  return Number(result.rows[0].epoch);
}

function codeAt(seed, timeStep) {
  return generateSync({ secret: seed, epoch: timeStep * 30, digits: 6, period: 30 });
}

async function codes(payload, seed) {
  // Evitar uma virada de relógio durante as duas disputas, sem alterar o relógio.
  for (let i = 0; i < 2; i += 1) {
    const now = await epoch(payload);
    const step = Math.floor(now / 30);
    const previous = codeAt(seed, step - 1);
    const current = codeAt(seed, step);
    const next = codeAt(seed, step + 1);
    if (now % 30 <= 12 && previous !== current && current !== next) {
      return { previous, current, step };
    }
    await delay((31 - (now % 30)) * 1000);
  }
  throw new Error('Janela TOTP de prova indisponível.');
}

async function waitBlocked(holder) {
  for (let i = 0; i < 30; i += 1) {
    await holder.query('SELECT pg_stat_clear_snapshot()');
    const result = await holder.query(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() ' +
        "AND wait_event_type = 'Lock' AND query ILIKE '%ntc_identity_bootstrap%FOR UPDATE%'",
    );
    if (result.rows[0].n >= 2) return;
    await delay(50);
  }
  throw new Error('Disputa de fator não observada.');
}

async function contend(payload, makeCall) {
  const holder = await payload.db.pool.connect();
  let completion;
  let observationError;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT singleton FROM public.ntc_identity_bootstrap FOR UPDATE');
    const calls = Array.from({ length: 50 }, (_, i) => makeCall(i));
    completion = Promise.allSettled(calls);
    await waitBlocked(holder);
  } catch (error) {
    observationError = error;
  } finally {
    try {
      await holder.query('ROLLBACK');
    } finally {
      holder.release();
    }
  }
  const results = await completion;
  if (observationError) throw observationError;
  assert.equal(results.length, 50);
  for (const result of results) assert.equal(result.status, 'fulfilled');
  assert.equal(results.filter((result) => result.value === true).length, 1);
  assert.equal(results.filter((result) => result.value === false).length, 49);
}

let seed;
try {
  const a = await open('totp-a');
  const b = await open('totp-b');
  assert.notEqual(a.db.pool, b.db.pool);
  const first = createNativeTotpService(a, context);
  const second = createNativeTotpService(b, context);
  assert.equal((await a.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const administrator = await fixture(a, 'totp-admin-ci', 'administrator');
  const editor = await fixture(a, 'totp-editor-ci', 'editor');
  let adminSession = await loginNativeSession(b, administrator.credentials);
  const primary = await loginNativeSession(a, editor.credentials);
  const other = await loginNativeSession(b, editor.credentials);

  stage = 'inscrição vinculada à sessão';
  await assert.rejects(first.begin('invalid'), SessionDenied);
  const registration = await first.begin(primary.token);
  assert.ok(registration);
  const uri = new URL(registration.uri);
  seed = Buffer.from(new ScureBase32Plugin().decode(uri.searchParams.get('secret')));
  assert.equal(seed.length, 20);
  const pending = await state(b, editor.id);
  assert.equal(pending.state, 'pending');
  assert.equal(pending.last_step, null);
  assert.ok(!pending.envelope.includes(seed.toString('hex')));
  assert.ok(!pending.envelope.includes(uri.searchParams.get('secret')));
  assert.equal(await second.begin(other.token), null);
  assert.equal(await second.activate(other.token, '000000'), false);
  assert.equal(await second.activate(adminSession.token, '000000'), false);
  assert.equal((await state(b, editor.id)).attempts, 0);
  assert.equal(await first.prove(primary.token, '000000'), false);

  stage = 'falhas e expiração da inscrição';
  const age = "UPDATE public.users_sessions SET created_at = now() - interval '6 minutes'";
  await a.db.pool.query(age + ' WHERE _parent_id = $1', [administrator.id]);
  assert.equal(await second.begin(adminSession.token), null);
  const previousAdmin = adminSession.token;
  assert.equal(await logoutNativeSession(a, previousAdmin), true);
  adminSession = await loginNativeSession(b, administrator.credentials);
  await assert.rejects(first.begin(previousAdmin), SessionDenied);
  const adminPending = await second.begin(adminSession.token);
  assert.ok(adminPending);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(await second.activate(adminSession.token, 'invalid'), false);
  }
  assert.equal((await state(a, administrator.id)).attempts, 5);
  assert.equal(await second.begin(adminSession.token), null);
  assert.equal(await second.activate(adminSession.token, 'invalid'), false);
  assert.equal((await state(a, administrator.id)).attempts, 5);
  const expire = "UPDATE public.ntc_native_totp SET pending_until = now() - interval '1 second'";
  await a.db.pool.query(expire + ' WHERE account_id = $1', [administrator.id]);
  assert.equal(await second.activate(adminSession.token, '000000'), false);
  const replacement = await second.begin(adminSession.token);
  assert.ok(replacement);
  assert.equal((await state(a, administrator.id)).attempts, 0);

  stage = 'ativação e consumo concorrentes';
  const window = await codes(a, seed);
  await contend(a, (i) => {
    const service = i % 2 ? first : second;
    return service.activate(primary.token, window.previous);
  });
  const active = await state(b, editor.id);
  assert.equal(active.state, 'active');
  assert.equal(active.enrollment_sid, null);
  assert.equal(Number(active.last_step), window.step - 1);
  assert.equal(await second.begin(other.token), null);
  assert.equal(await second.prove(other.token, window.previous), false);
  const before = await state(b, editor.id);
  const wrongContext = { ...context, key: createSecretKey(randomBytes(32)) };
  const wrongKey = createNativeTotpService(b, wrongContext);
  await assert.rejects(wrongKey.prove(other.token, window.current), {
    name: 'NativeTotpEnvelopeError',
  });
  assert.deepEqual(await state(a, editor.id), before);
  console.log('OK: ativação 50 chamadas, um vencedor, 49 recusas; rollback de chave incorreta.');

  await contend(a, (i) => {
    if (i % 2) return first.prove(primary.token, window.current);
    return second.prove(other.token, window.current);
  });
  const consumed = await state(a, editor.id);
  assert.equal(Number(consumed.last_step), window.step);
  assert.equal(consumed.attempts, 5);
  assert.ok(consumed.locked_until instanceof Date);
  assert.equal(await first.prove(primary.token, window.current), false);
  const expected = { id: editor.id, role: 'editor', assurance: 'password' };
  assert.deepEqual(await inspectNativeSession(b, primary.token), expected);
  assert.deepEqual(await inspectNativeSession(a, other.token), expected);
  console.log('OK: consumo 50 chamadas, um vencedor, 49 recusas, bloqueio de fator persistido.');

  stage = 'suspensão e revogação';
  const change = {
    actorId: administrator.id,
    targetId: editor.id,
    field: 'status',
    value: 'suspended',
  };
  assert.equal((await changeNativeAccount(b, change)).revokedSessions, 2);
  await assert.rejects(first.begin(primary.token), SessionDenied);
  await assert.rejects(second.prove(other.token, window.current), SessionDenied);
  await changeNativeAccount(b, { ...change, value: 'active' });
  const reactivated = await loginNativeSession(a, editor.credentials);
  assert.equal(await first.begin(reactivated.token), null);
  assert.equal(await first.prove(reactivated.token, window.current), false);
  assert.deepEqual(await inspectNativeSession(a, reactivated.token), expected);
  assert.equal(await logoutNativeSession(b, reactivated.token), true);
  assert.equal(await logoutNativeSession(a, adminSession.token), true);

  stage = 'limpeza';
  for (const item of [administrator, editor]) {
    await a.delete({ collection: 'users', id: item.id, overrideAccess: true });
  }
  assert.equal((await b.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const count = await a.db.pool.query('SELECT count(*)::int AS n FROM public.ntc_native_totp');
  assert.equal(count.rows[0].n, 0);
  console.log('OK: suspensão, reativação sem bypass e zero fatores residuais; assurance password.');
} catch (error) {
  console.error('Falha na prova TOTP: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  seed?.fill(0);
  const closed = await Promise.allSettled(instances.map((payload) => payload.destroy()));
  if (closed.some((result) => result.status === 'rejected')) {
    console.error('Falha no encerramento dos pools TOTP.');
    process.exitCode = 1;
  }
}
