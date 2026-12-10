import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { concurrencyTransport } from '../cms-identity/concurrency-transport.mjs';
import { reconcileMfaKeys } from '../cms-identity/mfa-key-reconciliation.mjs';
import { createDurableMfaAuthority } from './authority.mjs';

const identity = 'ntc_cms_identity_poc';
const metadata = 'ntc_cms_authority_poc';
const args = process.argv.slice(2);
const identityPassword = process.env.PGPASSWORD;
const authorityPassword = process.env.NTC_AUTHORITY_POC_PASSWORD;
assert.equal(args[0], '--ci-poc');
assert.match(authorityPassword ?? '', /^[a-f0-9]{64}$/);
assert.notEqual(identityPassword, authorityPassword);
const transport = concurrencyTransport(args, process.env, process.platform);
delete process.env.PGPASSWORD;
delete process.env.NTC_AUTHORITY_POC_PASSWORD;
const env = { ...transport.env, PGCONNECT_TIMEOUT: '5', PGCLIENTENCODING: 'UTF8' };
const children = new Set();
const runId = randomBytes(8).toString('hex');
const schema = 'ntc_identity_test_' + runId;
const app = (suffix) => 'ntc-auth-' + runId + '-' + suffix;

function start(database, password, name, sql, keepOpen = false) {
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
      database,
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

function fixtureClient(database, password, targetSchema, suffix = 'client') {
  const task = start(database, password, app(suffix), '', true);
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

async function query(database, password, sql) {
  const result = await start(database, password, app('observer'), sql).done;
  assert.ok(!result.spawnError && !result.timedOut, 'Falha de processo ou timeout.');
  assert.equal(result.code, 0, 'Comando PostgreSQL reprovado.');
  return result.stdout;
}

const identityQuery = (sql) => query(identity, identityPassword, sql);
const authorityQuery = (sql) => query(metadata, authorityPassword, sql);
const connectIdentity = async () => fixtureClient(identity, identityPassword, schema);
const connectAuthority = async () => fixtureClient(metadata, authorityPassword, schema);

async function exclusiveClaim(authority) {
  await authority.fence();
  const holder = fixtureClient(metadata, authorityPassword, schema, 'holder');
  let pending;
  let released = false;
  try {
    await holder.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await holder.query("SET LOCAL synchronous_commit = 'on'");
    const result = await holder.query('SELECT ntc_authority.claim() AS token');
    const token = result.rows[0].token;
    pending = Promise.allSettled([authority.claim()]);
    const deadline = Date.now() + 3500;
    const lockQuery =
      "SELECT EXISTS (SELECT 1 FROM pg_stat_activity w JOIN pg_stat_activity h ON h.pid = ANY(pg_blocking_pids(w.pid)) WHERE w.application_name = '" +
      app('client') +
      "' AND h.application_name = '" +
      app('holder') +
      "');";
    let observed = false;
    while (Date.now() < deadline) {
      if ((await authorityQuery(lockQuery)) === 't') {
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

const authority = createDurableMfaAuthority({
  connect: connectAuthority,
  // Somente UUID sintético. Não cria ou exporta material criptográfico.
  provisionKey: async () => randomUUID(),
});
let created = false;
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
  const token = await exclusiveClaim(authority);
  const abandoned = await authority.stage(token, []);
  assert.equal(abandoned.version, 4);
  await authority.fence();
  await assert.rejects(authority.activate(token, abandoned));

  // Identidade sem versões: a autoridade mantém as quatro versões externas.
  const plan = await reconcileMfaKeys({ authority, connect: connectIdentity });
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
  console.log('OK adaptador autoridade: reconciliação real entre dois bancos');

  const binding = { keyVersion: plan.version, keyId: plan.keyId };
  const reservations = await Promise.all([
    authority.reserveUse(binding),
    authority.reserveUse(binding),
  ]);
  assert.deepEqual(reservations.sort(), ['1', '2']);
  const uses = await authorityQuery(
    'SELECT reserved_uses FROM ntc_authority.key_versions WHERE version = 5;',
  );
  assert.equal(uses, '2');
  console.log('OK adaptador autoridade: reservas concorrentes distintas e duráveis');

  await authority.fence();
  await assert.rejects(authority.reserveUse(binding));
  const final = await authorityQuery(
    'SELECT active_version IS NULL AND high_water = 5 FROM ntc_authority.control;',
  );
  assert.equal(final, 't');
  const retained = await authorityQuery(
    'SELECT count(*) FROM ntc_authority.key_versions WHERE version <= 5;',
  );
  assert.equal(retained, '5');
  console.log('OK adaptador autoridade: barreira conserva histórico e bloqueia uso');
} finally {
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
