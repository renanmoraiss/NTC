import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, executeAuthStrategies, getPayload } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mjs';
import { AccountChangeDenied, changeNativeAccount } from './native-account-transactions.mjs';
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
  throw new Error('Prova de contas exclusiva do CI hospedado.');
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

async function fixture(payload, prefix, role, verify = true) {
  const data = {
    email: prefix + '@example.invalid',
    password: randomBytes(32).toString('hex'),
  };
  const created = await payload.create({
    collection: 'users',
    data: { ...data, role, status: 'active' },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  if (verify) {
    const stored = await payload.findByID({
      collection: 'users',
      id: created.id,
      overrideAccess: true,
      showHiddenFields: true,
    });
    const verificationToken = stored._verificationToken;
    assert.ok(typeof verificationToken === 'string' && verificationToken.length > 0);
    const verification = { collection: 'users', token: verificationToken };
    assert.equal(await payload.verifyEmail(verification), true);
  }
  return { id: created.id, data };
}

async function login(payload, fixture) {
  const result = await payload.login({
    collection: 'users',
    data: fixture.data,
    overrideAccess: false,
  });
  assert.ok(typeof result.token === 'string' && result.token.length > 0);
  return result.token;
}

async function auth(payload, token) {
  const result = await executeAuthStrategies({
    headers: new Headers({ Authorization: 'Bearer ' + token }),
    payload,
  });
  return result.user;
}

async function state(payload, id) {
  const result = await payload.db.pool.query(
    'SELECT role, status, _verified, ' +
      '(SELECT count(*)::int FROM public.users_sessions WHERE _parent_id = users.id) AS sessions ' +
      'FROM public.users WHERE id = $1',
    [id],
  );
  assert.equal(result.rows.length, 1);
  return result.rows[0];
}

const change = (payload, actorId, targetId, field, value) =>
  changeNativeAccount(payload, { actorId, targetId, field, value });

async function countEligible(payload) {
  const result = await payload.db.pool.query(
    "SELECT count(*)::int AS n FROM public.users WHERE role = 'administrator' " +
      "AND status = 'active' AND _verified IS TRUE",
  );
  return result.rows[0].n;
}

try {
  const a = await open('account-a');
  const b = await open('account-b');
  assert.notEqual(a.db.pool, b.db.pool);
  assert.equal((await a.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const adminA = await fixture(a, 'account-a-ci', 'administrator');
  const adminB = await fixture(a, 'account-b-ci', 'administrator');
  const editor = await fixture(a, 'account-editor-ci', 'editor');
  const pending = await fixture(a, 'account-pending-ci', 'administrator', false);
  const editorToken = await login(a, editor);
  const editorToken2 = await login(a, editor);
  const adminTokenA = await login(a, adminA);
  const adminTokenB = await login(a, adminB);
  assert.ok((await auth(b, editorToken))?.id === editor.id);
  assert.ok((await auth(b, editorToken2))?.id === editor.id);
  assert.equal(await countEligible(b), 2);

  stage = 'recusas de entrada e ator';
  await assert.rejects(change(b, editor.id, adminA.id, 'role', 'author'), AccountChangeDenied);
  await assert.rejects(change(b, pending.id, adminA.id, 'role', 'author'), AccountChangeDenied);
  await assert.rejects(change(b, adminA.id, editor.id, 'email', 'bad'), AccountChangeDenied);
  await assert.rejects(change(b, adminA.id, 2147483647, 'role', 'author'), AccountChangeDenied);
  await assert.rejects(
    changeNativeAccount(b, {
      actorId: adminA.id,
      targetId: editor.id,
      field: 'role',
      value: 'author',
      assurance: 'mfa',
    }),
    AccountChangeDenied,
  );
  assert.deepEqual(await change(b, adminA.id, editor.id, 'role', 'editor'), {
    changed: false,
    revokedSessions: 0,
  });
  assert.equal((await state(b, editor.id)).sessions, 2);
  console.log('OK: ator não elegível, campos arbitrários e identidade inexistente recusados.');

  stage = 'rollback após escrita';
  const blocker = await a.db.pool.connect();
  try {
    await blocker.query('BEGIN');
    const lockSQL = 'SELECT id FROM public.users_sessions WHERE _parent_id = $1 FOR UPDATE';
    await blocker.query(lockSQL, [editor.id]);
    const completion = change(b, adminA.id, editor.id, 'status', 'suspended').then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    let observed = false;
    for (let i = 0; i < 40 && !observed; i += 1) {
      await blocker.query('SELECT pg_stat_clear_snapshot()');
      const result = await blocker.query(
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() ' +
          'AND pg_backend_pid() = ANY(pg_blocking_pids(pid)) ' +
          "AND query LIKE 'DELETE FROM public.users_sessions%') AS blocked",
      );
      observed = result.rows[0]?.blocked === true;
      if (!observed) await delay(50);
    }
    const result = await completion;
    assert.equal(observed, true);
    assert.equal(result.error?.code, '55P03');
  } finally {
    try {
      await blocker.query('ROLLBACK');
    } finally {
      blocker.release();
    }
  }
  assert.deepEqual(await state(a, editor.id), {
    role: 'editor',
    status: 'active',
    _verified: true,
    sessions: 2,
  });
  assert.ok((await auth(b, editorToken))?.id === editor.id);
  console.log('OK: falha de revogação após UPDATE desfez papel/estado e preservou sessões.');

  stage = 'alteração e revogação';
  assert.deepEqual(await change(b, adminA.id, editor.id, 'role', 'author'), {
    changed: true,
    revokedSessions: 2,
  });
  assert.equal(await auth(a, editorToken), null);
  assert.equal(await auth(a, editorToken2), null);
  const fresh = await login(a, editor);
  assert.ok((await auth(b, fresh))?.role === 'author');
  assert.deepEqual(await change(b, adminA.id, editor.id, 'status', 'suspended'), {
    changed: true,
    revokedSessions: 1,
  });
  assert.equal(await auth(a, fresh), null);
  assert.equal((await state(a, editor.id)).status, 'suspended');
  assert.deepEqual(await change(b, adminA.id, editor.id, 'status', 'active'), {
    changed: true,
    revokedSessions: 0,
  });
  assert.equal((await state(a, editor.id)).sessions, 0);
  assert.equal(await auth(a, fresh), null);
  assert.ok((await auth(b, adminTokenA))?.id === adminA.id);
  assert.ok((await auth(b, adminTokenB))?.id === adminB.id);
  console.log('OK: mudança de papel e suspensão revogaram JWTs nativos já emitidos.');

  stage = '50 alterações concorrentes';
  const holder = await a.db.pool.connect();
  let completion;
  let blocked = false;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT singleton FROM public.ntc_identity_bootstrap FOR UPDATE');
    const attempts = Array.from({ length: 50 }, (_, i) => {
      if (i % 2) return change(a, adminA.id, adminA.id, 'role', 'author');
      return change(b, adminB.id, adminB.id, 'status', 'suspended');
    });
    completion = Promise.allSettled(attempts);
    for (let i = 0; i < 30 && !blocked; i += 1) {
      await holder.query('SELECT pg_stat_clear_snapshot()');
      const result = await holder.query(
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() ' +
          'AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked',
      );
      blocked = result.rows[0]?.blocked === true;
      if (!blocked) await delay(50);
    }
  } finally {
    try {
      await holder.query('ROLLBACK');
    } finally {
      holder.release();
    }
  }
  const results = await completion;
  assert.equal(blocked, true);
  assert.equal(results.filter((r) => r.status === 'fulfilled' && r.value.changed).length, 1);
  const isDenied = (r) => r.status === 'rejected' && r.reason instanceof AccountChangeDenied;
  const denied = results.filter(isDenied);
  assert.equal(denied.length, 49);
  assert.equal(await countEligible(b), 1);
  const aState = await state(b, adminA.id);
  const survivor = aState.role === 'administrator' ? adminA : adminB;
  const loser = survivor === adminA ? adminB : adminA;
  const survivorToken = survivor === adminA ? adminTokenA : adminTokenB;
  const loserToken = survivor === adminA ? adminTokenB : adminTokenA;
  assert.equal(await auth(b, loserToken), null);
  assert.ok((await auth(b, survivorToken))?.id === survivor.id);
  await assert.rejects(change(a, survivor.id, survivor.id, 'role', 'author'), AccountChangeDenied);
  const suspendLast = change(a, survivor.id, survivor.id, 'status', 'suspended');
  await assert.rejects(suspendLast, AccountChangeDenied);
  await assert.rejects(change(a, loser.id, survivor.id, 'role', 'author'), AccountChangeDenied);
  assert.equal(await countEligible(b), 1);
  assert.equal((await state(b, pending.id))._verified, false);
  console.log('OK: 50 chamadas, dois pools, um vencedor, 49 recusas; último admin preservado.');

  stage = 'limpeza das fixtures';
  for (const item of [adminA, adminB, editor, pending]) {
    await a.delete({ collection: 'users', id: item.id, overrideAccess: true });
  }
  assert.equal((await b.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const sessions = await b.db.pool.query('SELECT count(*)::int AS n FROM public.users_sessions');
  assert.equal(sessions.rows[0].n, 0);
  console.log('OK: contas e sessões sintéticas removidas.');
} catch (error) {
  console.error('Falha na prova de contas: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  const closed = await Promise.allSettled(instances.map((payload) => payload.destroy()));
  if (closed.some((result) => result.status === 'rejected')) {
    console.error('Falha no encerramento dos pools de contas.');
    process.exitCode = 1;
  }
}
