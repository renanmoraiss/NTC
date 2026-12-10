import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { concurrencyTransport } from '../cms-identity/concurrency-transport.mjs';
import { reconcileMfaKeys } from '../cms-identity/mfa-key-reconciliation.mjs';
import {
  createMfaFenceAuthority,
  createMfaRecoveryAuthority,
  createMfaUsageAuthority,
} from './authority.mjs';
import {
  createAuthorizedMfaSealer,
  createExperimentalMfaKeyProvider,
} from './mfa-key-provider.mjs';

const identity = 'ntc_cms_identity_poc';
const metadata = 'ntc_cms_authority_poc';
const args = process.argv.slice(2);
const identityPassword = process.env.PGPASSWORD;
const authorityPassword = process.env.NTC_AUTHORITY_POC_PASSWORD;
const recoveryPassword = process.env.NTC_AUTHORITY_RECOVERY_PASSWORD;
const fencePassword = process.env.NTC_AUTHORITY_FENCE_PASSWORD;
const usagePassword = process.env.NTC_AUTHORITY_USAGE_PASSWORD;
const recoveryRole = 'ntc_authority_recovery_login_poc';
const fenceRole = 'ntc_authority_fence_login_poc';
const usageRole = 'ntc_authority_usage_login_poc';
assert.equal(args[0], '--ci-poc');
const passwords = [
  identityPassword,
  authorityPassword,
  recoveryPassword,
  fencePassword,
  usagePassword,
];
for (const password of passwords) {
  if (!/^[a-f0-9]{64}$/.test(password ?? '')) throw new Error('Credencial de fixture inválida.');
}
assert.equal(new Set(passwords).size, passwords.length);
const transport = concurrencyTransport(args, process.env, process.platform);
delete process.env.PGPASSWORD;
delete process.env.NTC_AUTHORITY_POC_PASSWORD;
delete process.env.NTC_AUTHORITY_RECOVERY_PASSWORD;
delete process.env.NTC_AUTHORITY_FENCE_PASSWORD;
delete process.env.NTC_AUTHORITY_USAGE_PASSWORD;
const env = { ...transport.env, PGCONNECT_TIMEOUT: '5', PGCLIENTENCODING: 'UTF8' };
const children = new Set();
const runId = randomBytes(8).toString('hex');
const schema = 'ntc_identity_test_' + runId;
const app = (suffix) => 'ntc-auth-' + runId + '-' + suffix;

function start(database, password, name, sql, keepOpen = false, role = database) {
  const child = spawn(
    transport.command,
    [
      ...transport.prefix,
      '-X',
      '-w',
      '-q',
      '-A',
      '-t',
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      role,
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-v',
      'VERBOSITY=verbose',
      '-f',
      '-',
    ],
    {
      env: { ...env, PGPASSWORD: password, PGAPPNAME: name },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  let stdout = '';
  let spawnError = false;
  let timedOut = false;
  let finished = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 45000);
  const done = new Promise((resolve) => {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (data) => (stdout += data));
    child.stderr.resume();
    child.on('error', () => {
      spawnError = true;
    });
    // Um erro de pipe pode ocorrer quando psql já encerrou após rejeição SQL.
    child.stdin.on('error', () => {});
    child.on('close', (code) => {
      clearTimeout(timer);
      finished = true;
      children.delete(task);
      resolve({ code, stdout: stdout.trim(), spawnError, timedOut });
    });
  });
  const task = {
    child,
    done,
    get stdout() {
      return stdout;
    },
    get finished() {
      return finished;
    },
  };
  children.add(task);
  child.stdin.write("SET statement_timeout = '30s';\nSET lock_timeout = '20s';\n" + sql + '\n');
  if (!keepOpen) child.stdin.end();
  return task;
}

function fixtureClient(database, password, targetSchema, suffix = 'client', role = database) {
  const task = start(database, password, app(suffix), '', true, role);
  let sequence = 0;
  return {
    async query(sql, values = []) {
      const literal = (value) => {
        assert.match(value, /^(?:[0-9a-f-]{36}|[0-9]+|enrollment|authentication)$/);
        return "'" + value + "'";
      };
      const bound = sql
        .replaceAll('ntc_identity.', targetSchema + '.')
        .replace(/\$(\d+)/g, (_, n) => literal(values[Number(n) - 1]));
      const marker = 'ntc_fixture_end_' + ++sequence;
      const select = bound.startsWith('SELECT ');
      const statement = select ? 'SELECT row_to_json(q) FROM (' + bound + ') q;' : bound + ';';
      const offset = task.stdout.length;
      // psql em modo quiet suprime command tags. Habilitar apenas para COMMIT.
      const commandTag = sql === 'COMMIT';
      const script = commandTag ? '\\unset QUIET\n' + statement + '\n\\set QUIET on' : statement;
      task.child.stdin.write(script + '\n\\echo ' + marker + '\n');
      const deadline = Date.now() + 12000;
      while (!task.finished && Date.now() < deadline) {
        const output = task.stdout.slice(offset);
        if (output.includes(marker + '\n')) {
          const payload = output.split(marker)[0].trim();
          if (commandTag) {
            assert.ok(['COMMIT', 'ROLLBACK'].includes(payload), 'Command tag inválido.');
            return { rows: [], command: payload };
          }
          const lines = payload.split('\n').filter(Boolean);
          const rows = lines.map((line) => JSON.parse(line));
          return { rows };
        }
        await delay(20);
      }
      throw new Error('Consulta da fixture indisponível.');
    },
    async release(discard) {
      if (discard) {
        task.child.stdin.destroy();
        task.child.kill();
      } else {
        task.child.stdin.end();
      }
      const result = await task.done;
      if (!discard) assert.equal(result.code, 0, 'Conexão não encerrada normalmente.');
    },
  };
}

async function query(database, password, sql, role = database) {
  const result = await start(database, password, app('observer'), sql, false, role).done;
  assert.ok(!result.spawnError && !result.timedOut, 'Falha de processo ou timeout.');
  assert.equal(result.code, 0, 'Comando PostgreSQL reprovado.');
  return result.stdout;
}

const identityQuery = (sql) => query(identity, identityPassword, sql);
const authorityQuery = (sql) => query(metadata, authorityPassword, sql);
const connectIdentity = async () => fixtureClient(identity, identityPassword, schema);
const connectRecovery = async () =>
  fixtureClient(metadata, recoveryPassword, schema, 'client', recoveryRole);
const connectFence = async () => fixtureClient(metadata, fencePassword, schema, 'fence', fenceRole);
const connectUsage = async () => fixtureClient(metadata, usagePassword, schema, 'usage', usageRole);
const recoveryQuery = (sql) => query(metadata, recoveryPassword, sql, recoveryRole);

async function exclusiveClaim() {
  await fence.fence();
  const holder = fixtureClient(metadata, recoveryPassword, schema, 'holder', recoveryRole);
  let pending;
  let released = false;
  try {
    await holder.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await holder.query("SET LOCAL synchronous_commit = 'on'");
    const result = await holder.query('SELECT ntc_authority.claim() AS token');
    const token = result.rows[0].token;
    pending = Promise.allSettled([recovery.claim()]);
    const deadline = Date.now() + 3500;
    const lockQuery =
      "SELECT EXISTS (SELECT 1 FROM pg_stat_activity w JOIN pg_stat_activity h ON h.pid = ANY(pg_blocking_pids(w.pid)) WHERE w.application_name = '" +
      app('client') +
      "' AND h.application_name = '" +
      app('holder') +
      "');";
    let observed = false;
    while (Date.now() < deadline) {
      if ((await recoveryQuery(lockQuery)) === 't') {
        observed = true;
        break;
      }
      await delay(50);
    }
    assert.ok(observed, 'Bloqueio real da autoridade não observado.');
    assert.equal((await holder.query('COMMIT')).command, 'COMMIT');
    await holder.release(false);
    released = true;
    const [loser] = await pending;
    assert.equal(loser.status, 'rejected');
    const persisted = await authorityQuery('SELECT attempt FROM ntc_authority.control;');
    assert.equal(persisted, token);
    console.log('OK adaptador autoridade: bloqueio real e tentativa exclusiva');
    return token;
  } finally {
    if (!released) await holder.release(true);
    if (pending) await pending;
  }
}

const provider = createExperimentalMfaKeyProvider();
const recovery = createMfaRecoveryAuthority({
  connect: connectRecovery,
  provisionKey: provider.provision.provisionKey,
});
const fence = createMfaFenceAuthority({ connect: connectFence });
const usage = createMfaUsageAuthority({ connect: connectUsage });
let created = false;
const secret = randomBytes(20);
try {
  const files = [
    '001_identity.sql',
    '002_invitations.sql',
    '004_totp_factors.sql',
    '005_mfa_challenges.sql',
    '007_mfa_key_registry.sql',
    '008_mfa_enrollment.sql',
    '009_mfa_key_recovery.sql',
  ];
  for (const file of files) {
    const url = new URL('../cms-identity/sql/' + file, import.meta.url);
    const migration = readFileSync(url, 'utf8').replace(/\bntc_identity\b/g, schema);
    await identityQuery(migration);
    created = true;
  }
  const initial = await authorityQuery('SELECT high_water FROM ntc_authority.control;');
  assert.equal(initial, '3');
  const token = await exclusiveClaim();
  const abandoned = await recovery.stage(token, []);
  assert.equal(abandoned.version, 4);
  provider.control.fence();
  await fence.fence();
  assert.throws(() => provider.control.activate(abandoned));
  await assert.rejects(recovery.activate(token, abandoned));

  // Identidade sem versões: a autoridade mantém as quatro versões externas.
  const plan = await reconcileMfaKeys({ authority: recovery, connect: connectIdentity });
  assert.equal(plan.version, 5);
  assert.notEqual(plan.keyId, abandoned.keyId);
  const identityVersion = await identityQuery(
    `SELECT version || '|' || key_id FROM ${schema}.mfa_key_versions WHERE state = 'active';`,
  );
  assert.equal(identityVersion, '5|' + plan.keyId);
  const externalVersion = await authorityQuery(
    "SELECT active_version || '|' || high_water FROM ntc_authority.control;",
  );
  assert.equal(externalVersion, '5|5');
  provider.control.activate(plan);
  console.log('OK adaptador autoridade: reconciliação real entre dois bancos');

  const binding = { keyVersion: plan.version, keyId: plan.keyId };
  const reservations = await Promise.all([usage.reserveUse(binding), usage.reserveUse(binding)]);
  assert.deepEqual(reservations.sort(), ['1', '2']);
  const uses = await authorityQuery(
    'SELECT reserved_uses FROM ntc_authority.key_versions WHERE version = 5;',
  );
  assert.equal(uses, '2');
  console.log('OK adaptador autoridade: reservas concorrentes distintas e duráveis');

  const context = { ...binding, accountId: randomUUID(), factorId: randomUUID() };
  const seal = createAuthorizedMfaSealer({ usage, crypto: provider.crypto });
  const envelope = await seal(context, secret);
  const plaintext = await provider.crypto.open(context, envelope);
  try {
    assert.deepEqual(plaintext, secret);
  } finally {
    plaintext.fill(0);
  }
  const spent = await authorityQuery(
    'SELECT reserved_uses FROM ntc_authority.key_versions WHERE version = 5;',
  );
  assert.equal(spent, '3');
  console.log('OK provedor MFA: cifra após reserva durável');

  provider.control.fence();
  await fence.fence();
  await assert.rejects(usage.reserveUse(binding));
  const final = await authorityQuery(
    'SELECT active_version IS NULL AND high_water = 5 FROM ntc_authority.control;',
  );
  assert.equal(final, 't');
  const retained = await authorityQuery(
    'SELECT count(*) FROM ntc_authority.key_versions WHERE version <= 5;',
  );
  assert.equal(retained, '5');
  console.log('OK adaptador autoridade: barreira conserva histórico e bloqueia uso');

  await assert.rejects(seal(context, secret));
  await assert.rejects(provider.crypto.seal(context, '4', secret));
  const historical = await provider.crypto.open(context, envelope);
  try {
    assert.deepEqual(historical, secret);
  } finally {
    historical.fill(0);
  }
  console.log('OK provedor MFA: bloqueio de cifra e leitura histórica');

  const next = await reconcileMfaKeys({ authority: recovery, connect: connectIdentity });
  assert.equal(next.version, 6);
  assert.notEqual(next.keyId, plan.keyId);
  provider.control.activate(next);
  const nextContext = { ...context, keyVersion: next.version, keyId: next.keyId };
  const nextEnvelope = await seal(nextContext, secret);
  const openedNext = await provider.crypto.open(nextContext, nextEnvelope);
  const openedOld = await provider.crypto.open(context, envelope);
  try {
    assert.deepEqual(openedNext, secret);
    assert.deepEqual(openedOld, secret);
    await assert.rejects(provider.crypto.open(nextContext, envelope));
    await assert.rejects(seal(context, secret));
  } finally {
    openedNext.fill(0);
    openedOld.fill(0);
  }
  const nextUses = await authorityQuery(
    'SELECT reserved_uses FROM ntc_authority.key_versions WHERE version = 6;',
  );
  assert.equal(nextUses, '1');
  provider.control.fence();
  await fence.fence();
  console.log('OK provedor MFA: nova versão e leitura anterior após reconciliação');
} finally {
  secret.fill(0);
  provider.control.fence();
  for (const task of children) {
    task.child.stdin.destroy();
    task.child.kill();
  }
  await Promise.all([...children].map((task) => task.done));
  if (created) {
    await identityQuery('DROP SCHEMA ' + schema + ' CASCADE;');
    const clean = await identityQuery(
      "SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname ~ '^ntc_identity_test_');",
    );
    assert.equal(clean, 't');
  }
}
