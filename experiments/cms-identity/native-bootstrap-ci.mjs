import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, getPayload } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mjs';
import { bootstrapNativeAdministrator, BootstrapClosed } from './native-bootstrap.mjs';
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
  throw new Error('Prova de bootstrap exclusiva do CI hospedado.');
}
const { connectionString } = readProbeEnvironment();
const instances = [];
const injected = new Error('Falha sintética após escrita.');
let stage = 'inicialização';

async function open(key) {
  const config = createNativeIdentityBoundary();
  config.collections[0].hooks = {
    afterChange: [
      ({ doc, operation }) => {
        if (operation === 'create' && doc.email === 'rollback-ci@example.invalid') {
          throw injected;
        }
        return doc;
      },
    ],
  };
  const payload = await getPayload({
    key,
    config: buildConfig({
      ...config,
      secret: randomBytes(32).toString('hex'),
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

const credentials = (prefix) => ({
  email: prefix + '@example.invalid',
  password: randomBytes(32).toString('hex'),
});

async function state(payload) {
  const { rows } = await payload.db.pool.query(
    'SELECT consumed, administrator_id, ' +
      '(SELECT count(*)::int FROM public.users) AS users, ' +
      '(SELECT count(*)::int FROM public.users_sessions) AS sessions ' +
      'FROM public.ntc_identity_bootstrap WHERE singleton = 1',
  );
  assert.equal(rows.length, 1);
  return rows[0];
}

async function assertUnused(payload, users) {
  assert.deepEqual(await state(payload), {
    consumed: false,
    administrator_id: null,
    users,
    sessions: 0,
  });
}

try {
  const a = await open('bootstrap-a');
  const b = await open('bootstrap-b');
  assert.notEqual(a.db.pool, b.db.pool);

  stage = 'conta existente';
  await assertUnused(a, 1);
  await assert.rejects(
    bootstrapNativeAdministrator(a, credentials('existing-ci')),
    BootstrapClosed,
  );
  await assertUnused(b, 1);
  // Remover somente a fixture já validada pela prova anterior 03B.2A.
  const previous = await a.find({ collection: 'users', limit: 2, overrideAccess: true });
  assert.equal(previous.totalDocs, 1);
  const fixture = previous.docs[0];
  assert.ok(fixture.email === 'native-ci@example.invalid' && fixture._verified === true);
  await a.delete({ collection: 'users', id: fixture.id, overrideAccess: true });
  await assertUnused(b, 0);

  stage = 'injeção de papel';
  await assert.rejects(
    bootstrapNativeAdministrator(a, { ...credentials('invalid-ci'), role: 'author' }),
    { message: 'Credencial sintética inválida.' },
  );
  await assertUnused(b, 0);

  stage = 'rollback após escrita';
  await assert.rejects(
    bootstrapNativeAdministrator(a, credentials('rollback-ci')),
    (error) => error === injected,
  );
  await assertUnused(b, 0);
  assert.equal(Object.keys(a.db.sessions).length, 0);
  console.log('OK: falha após escrita desfez conta e preservou bootstrap aberto.');

  stage = '50 tentativas concorrentes';
  const attempts = Array.from({ length: 50 }, (_, i) => credentials('race-ci-' + i));
  // Segurar a linha até observar disputa real no PostgreSQL, não apenas promises paralelas.
  const holder = await a.db.pool.connect();
  let completion;
  let blocked = false;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT singleton FROM public.ntc_identity_bootstrap FOR UPDATE');
    completion = Promise.allSettled(
      attempts.map((input, i) => bootstrapNativeAdministrator(i % 2 ? a : b, input)),
    );
    for (let i = 0; i < 30 && !blocked; i += 1) {
      await holder.query('SELECT pg_stat_clear_snapshot()');
      const observed = await holder.query(
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() ' +
          'AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked',
      );
      blocked = observed.rows[0]?.blocked === true;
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
  assert.equal(blocked, true, 'Disputa real pelo lock não observada.');
  const winners = results.filter((result) => result.status === 'fulfilled');
  assert.equal(winners.length, 1);
  assert.equal(
    results.filter(
      (result) => result.status === 'rejected' && result.reason instanceof BootstrapClosed,
    ).length,
    49,
  );
  const winner = winners[0].value;
  const winningInput = attempts[results.findIndex((result) => result.status === 'fulfilled')];
  assert.deepEqual(await state(b), {
    consumed: true,
    administrator_id: winner.id,
    users: 1,
    sessions: 0,
  });
  const user = await b.findByID({ collection: 'users', id: winner.id, overrideAccess: true });
  assert.ok(user.email === winningInput.email && user.role === 'administrator');
  assert.ok(user.status === 'active' && user._verified === false);
  assert.deepEqual(Object.keys(winner), ['id']);
  await assert.rejects(
    b.login({
      collection: 'users',
      data: winningInput,
      overrideAccess: false,
    }),
    (error) => error?.name === 'UnverifiedEmail',
  );
  assert.equal(Object.keys(a.db.sessions).length, 0);
  assert.equal(Object.keys(b.db.sessions).length, 0);
  console.log('OK: 50 chamadas em dois pools; um vencedor, 49 recusas e zero sessões.');

  stage = 'consumo persistente';
  await assert.rejects(bootstrapNativeAdministrator(b, credentials('replay-ci')), BootstrapClosed);
  // Exclusão privilegiada somente para a prova sintética de não reabertura.
  await b.delete({ collection: 'users', id: winner.id, overrideAccess: true });
  await assert.rejects(bootstrapNativeAdministrator(a, credentials('reopen-ci')), BootstrapClosed);
  assert.deepEqual(await state(b), {
    consumed: true,
    administrator_id: winner.id,
    users: 0,
    sessions: 0,
  });
  console.log('OK: bootstrap consumido não reabre mesmo após exclusão sintética da conta.');
} catch (error) {
  console.error('Falha na prova de bootstrap: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  const closed = await Promise.allSettled(instances.map((payload) => payload.destroy()));
  if (closed.some((result) => result.status === 'rejected')) {
    console.error('Falha no encerramento dos pools de bootstrap.');
    process.exitCode = 1;
  }
}
