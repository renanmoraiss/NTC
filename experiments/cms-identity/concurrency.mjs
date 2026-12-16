import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createInvitationToken } from './invitation-token.mts';
import { concurrencyTransport } from './concurrency-transport.mjs';
import { createMfaChallengeToken, verifyMfaChallenge } from './mfa-verifier.mts';
import { openTotpSecret, sealTotpSecret } from './totp-envelope.mts';
import { createLocalMfaSealer, enrollMfa } from './mfa-enrollment.mjs';
import { hotp } from './totp.mts';
import {
  createExperimentalRecoveryAuthority,
  reconcileMfaKeys,
} from './mfa-key-reconciliation.mjs';

const database = 'ntc_cms_identity_poc';
const transport = concurrencyTransport(process.argv.slice(2), process.env, process.platform);

const runId = randomBytes(8).toString('hex');
const schema = 'ntc_identity_test_' + runId;
const migration = readFileSync(new URL('./sql/001_identity.sql', import.meta.url), 'utf8');
assert.ok(migration.includes('CREATE SCHEMA ntc_identity;'));
const isolatedMigration = migration.replace(/\bntc_identity\b/g, schema);
const invitationMigration = readFileSync(
  new URL('./sql/002_invitations.sql', import.meta.url),
  'utf8',
);
const isolatedInvitationMigration = invitationMigration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedInvitationMigration));
assert.ok(!/\bntc_identity\b/.test(isolatedMigration));
const mfaMigration = readFileSync(new URL('./sql/004_totp_factors.sql', import.meta.url), 'utf8');
const isolatedMfaMigration = mfaMigration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedMfaMigration));
const challengeMigration = readFileSync(
  new URL('./sql/005_mfa_challenges.sql', import.meta.url),
  'utf8',
);
const isolatedChallengeMigration = challengeMigration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedChallengeMigration));
const capabilityMigration = readFileSync(
  new URL('./sql/006_mfa_capabilities.sql', import.meta.url),
  'utf8',
);
const prepareFunction = capabilityMigration.split('-- BEGIN MFA PREPARE FUNCTION')[1];
assert.ok(prepareFunction?.includes('-- END MFA PREPARE FUNCTION'));
const isolatedPrepare = prepareFunction
  .split('-- END MFA PREPARE FUNCTION')[0]
  .replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedPrepare));
const keyMigration = readFileSync(
  new URL('./sql/007_mfa_key_registry.sql', import.meta.url),
  'utf8',
);
const isolatedKeyMigration = keyMigration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedKeyMigration));
const enrollmentMigration = readFileSync(
  new URL('./sql/008_mfa_enrollment.sql', import.meta.url),
  'utf8',
);
const isolatedEnrollment = enrollmentMigration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedEnrollment));
const recoveryMigration = readFileSync(
  new URL('./sql/009_mfa_key_recovery.sql', import.meta.url),
  'utf8',
);
const isolatedRecovery = recoveryMigration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedRecovery));
const guard = migration.slice(migration.indexOf('DO $guard$'), migration.indexOf('CREATE SCHEMA'));
assert.ok(guard.startsWith('DO $guard$') && guard.includes('$guard$;'));

const env = transport.env;
env.PGPASSWORD = process.env.PGPASSWORD;
delete process.env.PGPASSWORD;
env.PGCONNECT_TIMEOUT = '5';
env.PGCLIENTENCODING = 'UTF8';
const children = new Set();

function start(name, sql, keepOpen = false) {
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
      env: { ...env, PGAPPNAME: name },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  let stdout = '';
  let stderr = '';
  let spawnError = false;
  let timedOut = false;
  let finished = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 45000);
  const done = new Promise((resolve) => {
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (data) => (stdout += data));
    child.stderr.on('data', (data) => (stderr += data));
    child.on('error', () => {
      spawnError = true;
    });
    // Um erro de pipe pode ocorrer quando psql já encerrou após rejeição SQL.
    child.stdin.on('error', () => {});
    child.on('close', (code) => {
      clearTimeout(timer);
      finished = true;
      children.delete(task);
      resolve({ code, stdout: stdout.trim(), stderr, spawnError, timedOut });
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

function verifyResult(result, expectedState, expectedMessage) {
  assert.ok(!result.spawnError && !result.timedOut, 'Falha de processo ou timeout.');
  if (expectedState) {
    assert.equal(result.code, 3, 'psql deveria interromper por erro SQL.');
    assert.ok(
      result.stderr.includes(expectedState + ':') && result.stderr.includes(expectedMessage),
      'Rejeição SQL não corresponde ao invariante esperado.',
    );
  } else {
    // Não imprimir stderr integral: erros de conexão podem conter informações locais.
    assert.equal(result.code, 0, 'Comando PostgreSQL reprovado.');
  }
  return result.stdout;
}

const app = (suffix) => 'ntc-id-' + runId + '-' + suffix;
async function query(sql) {
  return verifyResult(await start(app('observer'), sql).done);
}

async function waitFor(sql, task, reason) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (task.finished) throw new Error('Conexão encerrou antes da barreira: ' + reason);
    if ((await query(sql)) === 't') return;
    await delay(100);
  }
  throw new Error('Barreira concorrente não observada: ' + reason);
}

async function race(first, second, { rollback = false, state, message, beforeRelease } = {}) {
  const holderName = app('holder');
  const waiterName = app('waiter');
  const holder = start(holderName, 'BEGIN ISOLATION LEVEL READ COMMITTED;\n' + first, true);
  await waitFor(
    "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = '" +
      holderName +
      "' AND state = 'idle in transaction' AND btrim(query) = '" +
      first.replaceAll("'", "''") +
      "');",
    holder,
    'primeira transação aberta',
  );
  const waiter = start(
    waiterName,
    'BEGIN ISOLATION LEVEL READ COMMITTED;\n' + second + '\nCOMMIT;',
  );
  await waitFor(
    "SELECT EXISTS (SELECT 1 FROM pg_stat_activity w JOIN pg_stat_activity h ON h.pid = ANY(pg_blocking_pids(w.pid)) WHERE w.application_name = '" +
      waiterName +
      "' AND h.application_name = '" +
      holderName +
      "');",
    waiter,
    'segunda transação bloqueada pela primeira',
  );
  if (beforeRelease) await beforeRelease();
  holder.child.stdin.end(rollback ? 'ROLLBACK;\n' : 'COMMIT;\n');
  verifyResult(await holder.done);
  verifyResult(await waiter.done, state, message);
  console.log('  Bloqueio real observado; resultado das duas conexões conferido.');
}

const accounts = schema + '.accounts';
const control = schema + '.control';
const bootstrap = (email) => 'SELECT ' + schema + ".bootstrap_admin('" + email + "');";
const insert = (email, role = 'administrator') =>
  'INSERT INTO ' +
  accounts +
  " (email, role, status) VALUES ('" +
  email +
  "', '" +
  role +
  "', 'active');";
const update = (email, assignment) =>
  'UPDATE ' + accounts + ' SET ' + assignment + " WHERE email = '" + email + "';";
const a = 'race-a@ntc.example';
const b = 'race-b@ntc.example';
const duplicate = 'race-duplicate@ntc.example';
const suspend = "status = 'suspended'";
const demote = "role = 'author'";
const invariant = {
  state: '23514',
  message: 'Ao menos um administrador ativo deve permanecer.',
};

async function assertCounts(total, active) {
  assert.equal(
    await query(
      'SELECT (SELECT count(*) FROM ' +
        accounts +
        ') || ' +
        "'|' || " +
        '(SELECT count(*) FROM ' +
        accounts +
        " WHERE role = 'administrator' AND status = 'active') || '|' || " +
        '(SELECT active_administrators FROM ' +
        control +
        ' WHERE singleton);',
    ),
    [total, active, active].join('|'),
    'Contador, total ou estado divergente.',
  );
}

async function assertAccount(email, role, status, version) {
  assert.equal(
    await query(
      "SELECT role || '|' || status || '|' || security_version FROM " +
        accounts +
        " WHERE email = '" +
        email +
        "';",
    ),
    [role, status, version].join('|'),
    'Estado ou versão de segurança divergente.',
  );
}

async function assertOriginalEmpty() {
  assert.equal(
    await query(
      'SELECT (SELECT count(*) FROM ntc_identity.accounts) = 0 AND (SELECT count(*) FROM ntc_identity.invitations) = 0 AND (SELECT count(*) FROM ntc_identity.totp_factors) = 0 AND (SELECT count(*) FROM ntc_identity.mfa_challenges) = 0 AND EXISTS (SELECT 1 FROM ntc_identity.control WHERE singleton AND NOT initialized AND active_administrators = 0);',
    ),
    't',
    'O esquema original deve estar vazio; não alterar dados existentes.',
  );
  assert.equal(
    await query('SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions);'),
    't',
  );
  assert.equal(await query('SELECT count(*) FROM ntc_identity.mfa_key_control;'), '1');
  assert.equal(
    await query('SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations);'),
    't',
  );
  assert.equal(
    await query(
      'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries) AND EXISTS (SELECT 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked AND recovery_epoch = 0 AND last_recovery_floor = 0);',
    ),
    't',
  );
}

const invitations = schema + '.invitations';
const unavailable = { state: '23514', message: 'Convite indisponível.' };
const actor = (email) => '(SELECT id FROM ' + accounts + " WHERE email = '" + email + "')";
const invitation = (email) => '(SELECT id FROM ' + invitations + " WHERE email = '" + email + "')";
function issue(email, version, target, role, verifier) {
  return (
    'SELECT ' +
    schema +
    '.issue_invitation(' +
    actor(email) +
    ', ' +
    version +
    ", '" +
    target +
    "', '" +
    role +
    "', decode('" +
    verifier +
    "', 'hex'));"
  );
}
const consume = (token) => 'SELECT ' + schema + ".consume_invitation('" + token + "');";
function revoke(email, version, target) {
  return (
    'SELECT ' +
    schema +
    '.revoke_invitation(' +
    actor(email) +
    ', ' +
    version +
    ', ' +
    invitation(target) +
    ');'
  );
}

async function assertInvitation(email, expected, role = 'author') {
  const result = await query(
    "SELECT i.role || '|' || CASE WHEN i.consumed_at IS NOT NULL THEN 'consumed' WHEN i.revoked_at IS NOT NULL THEN 'revoked' ELSE 'pending' END || '|' || (SELECT count(*) FROM " +
      accounts +
      " a WHERE a.email = i.email) || '|' || (i.consumed_account_id IS NOT NULL AND EXISTS (SELECT 1 FROM " +
      accounts +
      " a WHERE a.id = i.consumed_account_id AND a.email = i.email AND a.role = i.role AND a.status = 'active' AND a.security_version = 1)) FROM " +
      invitations +
      " i WHERE i.email = '" +
      email +
      "';",
  );
  assert.equal(
    result,
    [
      role,
      expected,
      expected === 'consumed' ? '1' : '0',
      expected === 'consumed' ? 'true' : 'false',
    ].join('|'),
    'Estado do convite ou vínculo com identidade divergente.',
  );
}

async function testInvitations() {
  // Fixtures: administrador A versão 3 e B versão 4 (autor) após os cinco testes anteriores.
  await query(update(b, "role = 'administrator'"));
  const target = (n) => 'invite-race-' + n + '@ntc.example';
  const tokens = Array.from({ length: 8 }, () => createInvitationToken());
  const prepare = async (n, role = 'author') => {
    await query(issue(a, 3, target(n), role, tokens[n - 1].verifier));
    await assertInvitation(target(n), 'pending', role);
    return consume(tokens[n - 1].token);
  };

  console.log('6. Consumo duplo do mesmo token');
  const first = await prepare(1);
  await race(first, first, unavailable);
  await assertInvitation(target(1), 'consumed');

  console.log('7. Rollback do primeiro consumidor');
  const second = await prepare(2, 'editor');
  await race(second, second, { rollback: true });
  await assertInvitation(target(2), 'consumed', 'editor');

  console.log('8. Revogação vence consumo concorrente');
  const third = await prepare(3);
  await race(revoke(b, 5, target(3)), third, unavailable);
  await assertInvitation(target(3), 'revoked');

  console.log('9. Consumo vence revogação concorrente');
  const fourth = await prepare(4);
  await race(fourth, revoke(b, 5, target(4)), unavailable);
  await assertInvitation(target(4), 'consumed');

  console.log('10. Expiração durante espera pelo contador de administradores');
  const fifth = await prepare(5);
  // Fixture exclusiva: aproxima a expiração sem alterar a regra de 24 horas.
  await query(
    "WITH deadline AS (SELECT clock_timestamp() + interval '10 seconds' AS value) UPDATE " +
      invitations +
      " SET expires_at = deadline.value, issued_at = deadline.value - interval '24 hours' FROM deadline WHERE email = '" +
      target(5) +
      "';",
  );
  await race('SELECT 1 FROM ' + control + ' WHERE singleton FOR UPDATE;', fifth, {
    ...unavailable,
    beforeRelease: async () => {
      // Só passa se a segunda conexão já estava bloqueada antes da expiração.
      const remaining =
        'SELECT expires_at > clock_timestamp() FROM ' +
        invitations +
        " WHERE email = '" +
        target(5) +
        "';";
      assert.equal(await query(remaining), 't', 'Convite expirou antes da barreira.');
      await query(
        'SELECT pg_sleep(greatest(0, extract(epoch FROM expires_at - clock_timestamp())) + 0.1) FROM ' +
          invitations +
          " WHERE email = '" +
          target(5) +
          "';",
      );
      assert.equal(await query(remaining), 'f');
    },
  });
  await assertInvitation(target(5), 'pending');

  console.log('11. Suspensão do emissor vence consumo concorrente');
  const sixth = await prepare(6);
  await race(update(a, suspend), sixth, unavailable);
  await assertInvitation(target(6), 'pending');
  await query(update(a, "status = 'active'"));
  verifyResult(await start(app('observer'), sixth).done, unavailable.state, unavailable.message);
  await assertInvitation(target(6), 'pending');

  console.log('12. Dois administradores emitem convite para o mesmo e-mail');
  await race(
    issue(a, 5, target(7), 'author', tokens[6].verifier),
    issue(b, 5, target(7), 'editor', tokens[7].verifier),
    { state: '23505', message: 'invitation_pending_email' },
  );
  await assertInvitation(target(7), 'pending');
  await query(consume(tokens[6].token));
  await assertInvitation(target(7), 'consumed');
  await assertCounts(7, 2);
  assert.equal(await query('SELECT count(*) FROM ' + invitations + ';'), '7');
  console.log('7/7 cenários concorrentes de convites aprovados.');
}

async function testMfa() {
  // Cada cenário utiliza conta/fator próprios e nonce distinto. A janela é do servidor.
  const factors = schema + '.totp_factors';
  const prepare = async (n) => {
    const email = 'mfa-race-' + n + '@ntc.example';
    await query(insert(email, 'author'));
    const factor = await query('SELECT gen_random_uuid();');
    const nonce = n.toString(16).padStart(24, '0');
    await query(
      'SELECT ' +
        schema +
        '.enroll_totp(' +
        actor(email) +
        ", 1, '" +
        factor +
        "', 1, decode('" +
        nonce +
        "', 'hex'), decode(repeat('02', 20), 'hex'), decode(repeat('03', 16), 'hex'));",
    );
    const step = BigInt(await query('SELECT floor(extract(epoch FROM clock_timestamp()) / 30);'));
    const accept = (counter, activate = false) =>
      'SELECT ' +
      schema +
      '.accept_totp_step(' +
      actor(email) +
      ", 1, '" +
      factor +
      "', " +
      counter +
      ', ' +
      activate +
      ');';
    const revoke = 'SELECT ' + schema + '.revoke_totp(' + actor(email) + ", 1, '" + factor + "');";
    const verify = async (state, counter) => {
      assert.equal(
        await query(
          "SELECT state || '|' || coalesce(last_accepted_timestep::text, 'null') FROM " +
            factors +
            " WHERE id = '" +
            factor +
            "';",
        ),
        state + '|' + counter,
      );
    };
    return { email, factor, step, accept, revoke, verify };
  };
  const denied = { state: '23514', message: 'Fator MFA indisponível.' };

  console.log('13. Ativação concorrente do mesmo fator');
  const first = await prepare(1);
  await race(first.accept(first.step, true), first.accept(first.step, true), denied);
  await first.verify('active', first.step);

  console.log('14. Consumo concorrente do mesmo contador');
  const second = await prepare(2);
  await query(second.accept(second.step, true));
  await race(second.accept(second.step + 1n), second.accept(second.step + 1n), denied);
  await second.verify('active', second.step + 1n);

  console.log('15. Rollback do primeiro consumidor MFA');
  const third = await prepare(3);
  await query(third.accept(third.step, true));
  await race(third.accept(third.step + 1n), third.accept(third.step + 1n), { rollback: true });
  await third.verify('active', third.step + 1n);

  console.log('16. Revogação vence consumo concorrente');
  const fourth = await prepare(4);
  await query(fourth.accept(fourth.step, true));
  await race(fourth.revoke, fourth.accept(fourth.step + 1n), denied);
  await fourth.verify('revoked', fourth.step);

  console.log('17. Suspensão vence consumo concorrente');
  const fifth = await prepare(5);
  await query(fifth.accept(fifth.step, true));
  await race(update(fifth.email, suspend), fifth.accept(fifth.step + 1n), denied);
  await fifth.verify('active', fifth.step);
  console.log('5/5 cenários concorrentes de MFA aprovados.');

  const challenge = async (fixture, n, purpose = 'enrollment') => {
    const id = await query('SELECT gen_random_uuid();');
    const account = actor(fixture.email);
    const verifier = n.toString(16).padStart(64, '0');
    const step = purpose === 'enrollment' ? fixture.step : fixture.step + 1n;
    const args = `${account}, 1, '${fixture.factor}', '${id}', '${purpose}'`;
    const token = `decode('${verifier}', 'hex')`;
    await query(`SELECT ${schema}.issue_mfa_challenge(${args}, ${token});`);
    const consume = `SELECT ${schema}.consume_mfa_challenge(${args}, ${token}, ${step});`;
    const table = schema + '.mfa_challenges';
    const verify = async (consumed) => {
      assert.equal(
        await query(`SELECT consumed_at IS NOT NULL FROM ${table} WHERE id = '${id}';`),
        consumed ? 't' : 'f',
      );
    };
    return { consume, verify };
  };

  console.log('18. Consumo concorrente do mesmo desafio');
  const sixth = await prepare(6);
  const firstChallenge = await challenge(sixth, 1);
  await race(firstChallenge.consume, firstChallenge.consume, {
    state: '23514',
    message: 'Desafio MFA indisponível.',
  });
  await firstChallenge.verify(true);
  await sixth.verify('active', sixth.step);

  console.log('19. Rollback do consumo de desafio');
  const seventh = await prepare(7);
  const secondChallenge = await challenge(seventh, 2);
  await race(secondChallenge.consume, secondChallenge.consume, { rollback: true });
  await secondChallenge.verify(true);
  await seventh.verify('active', seventh.step);

  console.log('20. Desafios diferentes não reutilizam o mesmo contador');
  const eighth = await prepare(8);
  await query(eighth.accept(eighth.step, true));
  const thirdChallenge = await challenge(eighth, 3, 'authentication');
  const fourthChallenge = await challenge(eighth, 4, 'authentication');
  await race(thirdChallenge.consume, fourthChallenge.consume, denied);
  await thirdChallenge.verify(true);
  await fourthChallenge.verify(false);
  await eighth.verify('active', eighth.step + 1n);
  console.log('3/3 cenários concorrentes de desafios MFA aprovados.');
}

// Adaptador exclusivo das fixtures psql, não é driver de produção.
// Apenas literais de tipos conhecidos e schema aleatório; sem entrada HTTP.
function fixtureClient(targetSchema = schema) {
  const task = start(app('mfa-verifier'), '', true);
  let sequence = 0;
  return {
    async query(sql, values = []) {
      const literal = (value) => {
        if (Buffer.isBuffer(value)) return "decode('" + value.toString('hex') + "', 'hex')";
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
          for (const row of rows) {
            for (const field of ['nonce', 'ciphertext', 'auth_tag']) {
              if (typeof row[field] === 'string')
                row[field] = Buffer.from(row[field].slice(2), 'hex');
            }
          }
          return { rows };
        }
        await delay(20);
      }
      throw new Error('Consulta da fixture indisponível.');
    },
    release(discard) {
      if (discard) {
        task.child.stdin.destroy();
        task.child.kill();
      } else {
        task.child.stdin.end();
      }
    },
  };
}

async function testMfaVerifier() {
  const email = 'mfa-verifier@ntc.example';
  await query(insert(email, 'author'));
  const accountId = await query('SELECT ' + actor(email) + ';');
  const factorId = await query('SELECT gen_random_uuid();');
  const challengeId = await query('SELECT gen_random_uuid();');
  const context = { accountId, factorId, challengeId, securityVersion: 1n, purpose: 'enrollment' };
  const key = randomBytes(32);
  const secret = randomBytes(20);
  const envelope = sealTotpSecret(secret, key, { accountId, factorId, keyVersion: 1 });
  const hex = (buffer) => "decode('" + buffer.toString('hex') + "', 'hex')";
  const { token, verifier } = createMfaChallengeToken();
  const args = `'${accountId}', 1, '${factorId}'`;
  const cipher = [envelope.nonce, envelope.ciphertext, envelope.authTag].map(hex).join(', ');
  await query(`SELECT ${schema}.enroll_totp(${args}, 1, ${cipher});`);
  const challengeArgs = `${args}, '${challengeId}', 'enrollment', ${hex(verifier)}`;
  await query(`SELECT ${schema}.issue_mfa_challenge(${challengeArgs});`);
  const dependencies = { connect: async () => fixtureClient(), getKey: () => key };
  const table = schema + '.mfa_challenges';
  const factorTable = schema + '.totp_factors';
  const check = async (consumed, state) => {
    assert.equal(
      await query(`SELECT consumed_at IS NOT NULL FROM ${table} WHERE id = '${challengeId}';`),
      consumed ? 't' : 'f',
    );
    assert.equal(await query(`SELECT state FROM ${factorTable} WHERE id = '${factorId}';`), state);
  };
  try {
    const now = Number(await query('SELECT floor(extract(epoch FROM clock_timestamp()) * 1000);'));
    const step = BigInt(Math.floor(now / 30000));
    const code = hotp(secret, step);
    let invalid = '000000';
    while ([-1n, 0n, 1n, 2n].some((offset) => hotp(secret, step + offset) === invalid)) {
      invalid = String(Number(invalid) + 1).padStart(6, '0');
    }
    await assert.rejects(verifyMfaChallenge(dependencies, context, token, invalid));
    await check(false, 'pending');
    console.log('OK MFA integrado: código incorreto não consome');
    await assert.rejects(
      verifyMfaChallenge(dependencies, context, createMfaChallengeToken().token, code),
    );
    await check(false, 'pending');
    console.log('OK MFA integrado: token incorreto não consome');
    await assert.rejects(
      verifyMfaChallenge({ ...dependencies, getKey: () => Buffer.alloc(32) }, context, token, code),
    );
    await check(false, 'pending');
    console.log('OK MFA integrado: chave incorreta não consome');
    const rollback = {
      ...dependencies,
      connect: async () => {
        const client = fixtureClient();
        return {
          ...client,
          async query(sql, values) {
            if (sql === 'COMMIT') throw new Error('Falha sintética antes do commit.');
            return client.query(sql, values);
          },
        };
      },
    };
    await assert.rejects(verifyMfaChallenge(rollback, context, token, code));
    await check(false, 'pending');
    console.log('OK MFA integrado: rollback preserva desafio e fator');
    assert.equal(await verifyMfaChallenge(dependencies, context, token, code), true);
    await check(true, 'active');
    console.log('OK MFA integrado: prova real ativa e consome');
    await assert.rejects(verifyMfaChallenge(dependencies, context, token, code));
    await check(true, 'active');
    console.log('OK MFA integrado: replay recusado');
  } finally {
    secret.fill(0);
    key.fill(0);
  }
}

async function testKeyRegistry() {
  const table = schema + '.mfa_key_versions';
  const key = await query('SELECT gen_random_uuid();');
  const next = await query('SELECT gen_random_uuid();');
  const other = await query('SELECT gen_random_uuid();');
  const rotate = (version, id) => `SELECT ${schema}.rotate_mfa_key(${version}, '${id}');`;
  const reserve = (version, id) => `SELECT ${schema}.reserve_mfa_key_use(${version}, '${id}');`;
  const denied = { state: '23514', message: 'Registro de chave MFA indisponível.' };
  const status = async (version, expected) => {
    const sql = `SELECT state || '|' || reserved_uses FROM ${table} WHERE version = ${version};`;
    assert.equal(await query(sql), expected);
  };

  await query(rotate(0, key));
  await query(`UPDATE ${table} SET reserved_uses = 1048575 WHERE version = 1;`);
  console.log('21. Duas reservas disputam o último uso da chave');
  await race(reserve(1, key), reserve(1, key), denied);
  await status(1, 'active|1048576');

  console.log('22. Duas rotações disputam a mesma versão esperada');
  await race(rotate(1, next), rotate(1, other), denied);
  await status(1, 'decrypt_only|1048576');
  await status(2, 'active|0');

  console.log('23. Rotação vence reserva concorrente com versão anterior');
  await race(rotate(2, other), reserve(2, next), denied);
  await status(2, 'decrypt_only|0');
  await status(3, 'active|0');
  assert.equal(await query(`SELECT count(*) FROM ${table};`), '3');
  console.log('3/3 cenários concorrentes de registro de chaves aprovados.');
}

async function testEnrollmentPublication() {
  const email = 'mfa-publication@ntc.example';
  await query(insert(email, 'author'));
  const account = await query('SELECT ' + actor(email) + ';');
  const uuid = () => query('SELECT gen_random_uuid();');
  const key = await query('SELECT key_id FROM ' + schema + '.mfa_key_versions WHERE version = 3;');
  const next = await uuid();
  const factor = await uuid();
  const ticket = await uuid();
  const ticket2 = await uuid();
  const reservations = schema + '.mfa_enrollment_reservations';
  const denied = { state: '23514', message: 'Inscrição MFA indisponível.' };
  const reserve = (id) =>
    `SELECT * FROM ${schema}.reserve_mfa_enrollment('${id}', '${account}', 1, '${factor}');`;
  const publish = (id, version, keyId) =>
    `SELECT ${schema}.publish_mfa_enrollment('${id}', '${account}', 1, '${factor}', ${version}, '${keyId}', decode(repeat('01', 12), 'hex'), decode(repeat('02', 20), 'hex'), decode(repeat('03', 16), 'hex'));`;
  const state = async (id, expected) => {
    assert.equal(
      await query(`SELECT (published_at IS NOT NULL) FROM ${reservations} WHERE id = '${id}';`),
      expected,
    );
  };

  await query(reserve(ticket));
  console.log('24. Rotação vence publicação concorrente da versão anterior');
  await race(`SELECT ${schema}.rotate_mfa_key(3, '${next}');`, publish(ticket, 3, key), denied);
  await state(ticket, 'f');
  assert.equal(
    await query(`SELECT count(*) FROM ${schema}.totp_factors WHERE id = '${factor}';`),
    '0',
  );

  await query(reserve(ticket2));
  console.log('25. Duas publicações disputam a mesma reserva');
  const statement = publish(ticket2, 4, next);
  await race(statement, statement, denied);
  await state(ticket2, 't');
  assert.equal(
    await query(`SELECT count(*) FROM ${schema}.totp_factors WHERE id = '${factor}';`),
    '1',
  );
  assert.equal(
    await query(`SELECT reserved_uses FROM ${schema}.mfa_key_versions WHERE version = 3;`),
    '1',
  );
  assert.equal(
    await query(`SELECT reserved_uses FROM ${schema}.mfa_key_versions WHERE version = 4;`),
    '1',
  );
  console.log('2/2 cenários concorrentes de publicação MFA aprovados.');
}

async function testEnrollmentService() {
  const email = 'mfa-service@ntc.example';
  await query(insert(email, 'author'));
  const accountId = await query('SELECT ' + actor(email) + ';');
  const uuid = () => query('SELECT gen_random_uuid();');
  const factorId = await uuid();
  const rejectedFactor = await uuid();
  const keyId = await query(
    'SELECT key_id FROM ' + schema + '.mfa_key_versions WHERE version = 4;',
  );
  const nextKey = await uuid();
  const key = randomBytes(32);
  const secret = randomBytes(20);
  const context = { accountId, factorId, securityVersion: 1n };
  const factors = schema + '.totp_factors';
  const reservations = schema + '.mfa_enrollment_reservations';
  const versions = schema + '.mfa_key_versions';
  const seal = createLocalMfaSealer(async (id, version) => {
    assert.equal(id, keyId);
    assert.equal(version, 4);
    return { keyId, keyVersion: 4, key: Buffer.from(key) };
  });
  const dependencies = { connect: async () => fixtureClient(), seal };
  const count = async (where) => query('SELECT count(*) FROM ' + reservations + ' WHERE ' + where);
  const account = "account_id = '" + accountId + "'";
  const used = () => query('SELECT reserved_uses FROM ' + versions + ' WHERE version = 4;');
  try {
    assert.equal(await used(), '1');
    assert.equal(await enrollMfa(dependencies, context, secret), factorId);
    const raw = await query(
      `SELECT encode(nonce, 'hex') || '|' || encode(ciphertext, 'hex') || '|' || encode(auth_tag, 'hex') FROM ${factors} WHERE id = '${factorId}';`,
    );
    const [nonce, ciphertext, authTag] = raw.split('|').map((part) => Buffer.from(part, 'hex'));
    const opened = openTotpSecret({ nonce, ciphertext, authTag }, key, {
      accountId,
      factorId,
      keyVersion: 4,
    });
    try {
      assert.deepEqual(opened, secret);
    } finally {
      opened.fill(0);
    }
    assert.equal(await count(account + ' AND published_at IS NOT NULL'), '1');
    assert.equal(await used(), '2');
    console.log('OK inscrição Node: reserva durável e envelope autenticado');

    const failed = { ...dependencies, seal: async () => null };
    const rejected = { ...context, factorId: rejectedFactor };
    await assert.rejects(enrollMfa(failed, rejected, secret));
    assert.equal(await count(account + ' AND published_at IS NULL'), '1');
    assert.equal(await used(), '3');
    console.log('OK inscrição Node: falha do provedor conserva orçamento');

    const rotated = {
      ...dependencies,
      async seal(binding, input) {
        const envelope = await seal(binding, input);
        await query(`SELECT ${schema}.rotate_mfa_key(4, '${nextKey}');`);
        return envelope;
      },
    };
    await assert.rejects(enrollMfa(rotated, rejected, secret));
    assert.equal(await count(account + ' AND published_at IS NULL'), '2');
    assert.equal(await count(account + ' AND published_at IS NOT NULL'), '1');
    assert.equal(await used(), '4');
    assert.equal(
      await query(`SELECT count(*) FROM ${factors} WHERE id = '${rejectedFactor}';`),
      '0',
    );
    console.log('OK inscrição Node: rotação recusa publicação obsoleta');
  } finally {
    key.fill(0);
    secret.fill(0);
  }
}

async function testKeyRecovery() {
  const email = 'mfa-recovery@ntc.example';
  await query(insert(email, 'author'));
  const account = await query('SELECT ' + actor(email) + ';');
  const uuid = () => query('SELECT gen_random_uuid();');
  const key = await query('SELECT key_id FROM ' + schema + '.mfa_key_versions WHERE version = 5;');
  const next = await uuid();
  const other = await uuid();
  const factor = await uuid();
  const ticket = await uuid();
  const controlTable = schema + '.mfa_key_control';
  const history = schema + '.mfa_key_recoveries';
  const versions = schema + '.mfa_key_versions';
  await query(
    `SELECT * FROM ${schema}.reserve_mfa_enrollment('${ticket}', '${account}', 1, '${factor}');`,
  );
  const publish = `SELECT ${schema}.publish_mfa_enrollment('${ticket}', '${account}', 1, '${factor}', 5, '${key}', decode(repeat('01', 12), 'hex'), decode(repeat('02', 20), 'hex'), decode(repeat('03', 16), 'hex'));`;
  console.log('26. Bloqueio de recuperação vence publicação concorrente');
  await race(`SELECT ${schema}.begin_mfa_key_recovery();`, publish, {
    state: '23514',
    message: 'Inscrição MFA indisponível.',
  });
  assert.equal(await query(`SELECT recovery_blocked FROM ${controlTable};`), 't');
  assert.equal(
    await query(`SELECT count(*) FROM ${schema}.totp_factors WHERE id = '${factor}';`),
    '0',
  );
  console.log('27. Duas conclusões disputam o mesmo epoch de recuperação');
  const complete = (id) => `SELECT ${schema}.complete_mfa_key_recovery(1, 20, '${id}');`;
  await race(complete(next), complete(other), {
    state: '23514',
    message: 'Recuperação MFA indisponível.',
  });
  assert.equal(await query(`SELECT recovery_blocked FROM ${controlTable};`), 'f');
  assert.equal(await query(`SELECT version FROM ${versions} WHERE state = 'active';`), '21');
  const completed = await query(`SELECT count(*) FROM ${history} WHERE completed_at IS NOT NULL;`);
  assert.equal(completed, '1');
  assert.equal(
    await query(`SELECT state || '|' || reserved_uses FROM ${versions} WHERE version = 5;`),
    'decrypt_only|1',
  );
  console.log('2/2 cenários concorrentes de recuperação de chaves aprovados.');
}

async function testExternalRecovery() {
  const target = schema + '_restore';
  const authority = createExperimentalRecoveryAuthority();
  const connect = async () => fixtureClient(target);
  const migrations = [
    isolatedMigration,
    isolatedInvitationMigration,
    isolatedMfaMigration,
    isolatedChallengeMigration,
    isolatedPrepare,
    isolatedKeyMigration,
    isolatedEnrollment,
    isolatedRecovery,
  ];
  let initialized = false;
  const secret = randomBytes(20);
  try {
    for (const migration of migrations) {
      await query(migration.replaceAll(schema, target));
      initialized = true;
    }
    const old = await reconcileMfaKeys({ authority, connect });
    assert.equal(old.version, 1);
    const accountId = await query(`SELECT ${target}.bootstrap_admin('restore@ntc.example');`);
    const factorId = await query('SELECT gen_random_uuid();');
    const context = { accountId, factorId, securityVersion: 1n };
    assert.equal(await enrollMfa({ connect, seal: authority.seal }, context, secret), factorId);
    const oldBinding = { ...context, keyVersion: old.version, keyId: old.keyId };
    const raw = await query(
      `SELECT encode(nonce, 'hex') || '|' || encode(ciphertext, 'hex') || '|' || encode(auth_tag, 'hex') FROM ${target}.totp_factors WHERE id = '${factorId}';`,
    );
    const [nonce, ciphertext, authTag] = raw.split('|').map((part) => Buffer.from(part, 'hex'));
    const envelope = { nonce, ciphertext, authTag };

    // Simula versão confirmada externamente após o ponto de restauração.
    // Não restaura backup físico: o schema conserva o estado SQL anterior.
    authority.fence();
    const token = authority.claim();
    const oldRow = { version: old.version, keyId: old.keyId, state: 'active' };
    const missing = authority.stage(token, [oldRow]);
    authority.activate(token, missing);
    assert.equal(missing.version, 2);
    authority.fence();
    assert.throws(() => authority.seal(oldBinding, secret));
    const restored = await reconcileMfaKeys({ authority, connect });
    assert.equal(restored.version, 3);
    assert.notEqual(restored.keyId, missing.keyId);
    assert.equal(authority.status().active, 3);
    const activeVersion = await query(
      `SELECT version FROM ${target}.mfa_key_versions WHERE state = 'active';`,
    );
    assert.equal(activeVersion, '3');
    console.log('OK reconciliação externa: versão ausente do snapshot não reutilizada');

    const opened = authority.open(oldBinding, envelope);
    try {
      assert.deepEqual(opened, secret);
    } finally {
      opened.fill(0);
    }
    assert.throws(() => authority.seal(oldBinding, secret));
    console.log('OK reconciliação externa: leitura antiga preservada e cifragem antiga recusada');

    const nextAccount = await query(
      `INSERT INTO ${target}.accounts(email, role, status) VALUES ('new@ntc.example', 'author', 'active') RETURNING id;`,
    );
    const nextFactor = await query('SELECT gen_random_uuid();');
    const nextContext = { accountId: nextAccount, factorId: nextFactor, securityVersion: 1n };
    assert.equal(
      await enrollMfa({ connect, seal: authority.seal }, nextContext, secret),
      nextFactor,
    );
    const version = await query(
      `SELECT key_version FROM ${target}.totp_factors WHERE id = '${nextFactor}';`,
    );
    assert.equal(version, '3');
    console.log('OK reconciliação externa: inscrição real somente com nova versão');
  } finally {
    secret.fill(0);
    authority.fence();
    if (initialized) {
      await query('DROP SCHEMA ' + target + ' CASCADE;');
      assert.equal(await query("SELECT to_regnamespace('" + target + "') IS NULL;"), 't');
    }
  }
}

let created = false;
try {
  await query(guard);
  await assertOriginalEmpty();
  console.log('Esquema de teste exclusivo: ' + schema);
  await query(isolatedMigration);
  created = true;
  await query(isolatedInvitationMigration);
  await query(isolatedMfaMigration);
  await query(isolatedChallengeMigration);
  await query(isolatedPrepare);
  await query(isolatedKeyMigration);
  await query(isolatedEnrollment);
  await query(isolatedRecovery);

  console.log('1. Bootstrap duplo com commit do vencedor');
  await race(bootstrap(a), bootstrap(b), {
    state: '23514',
    message: 'Bootstrap já realizado.',
  });
  await assertCounts(1, 1);
  await assertAccount(a, 'administrator', 'active', 1);

  console.log('2. Suspensão e rebaixamento concorrentes de dois administradores');
  await query(insert(b));
  await race(update(a, suspend), update(b, demote), invariant);
  await assertCounts(2, 1);
  await assertAccount(a, 'administrator', 'suspended', 2);
  await assertAccount(b, 'administrator', 'active', 1);

  console.log('3. Ordem inversa: rebaixamento seguido de suspensão concorrente');
  await query(update(a, "status = 'active'"));
  await race(update(b, demote), update(a, suspend), invariant);
  await assertCounts(2, 1);
  await assertAccount(a, 'administrator', 'active', 3);
  await assertAccount(b, 'author', 'active', 2);

  console.log('4. Rollback da primeira transação libera a segunda');
  await query(update(b, "role = 'administrator'"));
  await race(update(a, suspend), update(b, demote), { rollback: true });
  await assertCounts(2, 1);
  await assertAccount(a, 'administrator', 'active', 3);
  await assertAccount(b, 'author', 'active', 4);

  console.log('5. Inserção concorrente de e-mail duplicado');
  await race(insert(duplicate, 'author'), insert(duplicate, 'author'), {
    state: '23505',
    message: 'accounts_email_key',
  });
  await assertCounts(3, 1);
  await assertAccount(duplicate, 'author', 'active', 1);
  console.log('5/5 cenários concorrentes de identidade aprovados.');
  await testInvitations();
  console.log('12/12 cenários concorrentes de identidade e convites aprovados.');
  await testMfa();
  console.log('20/20 cenários concorrentes aprovados.');
  await testMfaVerifier();
  await testKeyRegistry();
  console.log('23/23 cenários concorrentes aprovados.');
  await testEnrollmentPublication();
  console.log('25/25 cenários concorrentes aprovados.');
  await testEnrollmentService();
  await testKeyRecovery();
  console.log('27/27 cenários concorrentes aprovados.');
  await testExternalRecovery();
} finally {
  for (const task of children) {
    task.child.stdin.destroy();
    task.child.kill();
  }
  await Promise.all([...children].map((task) => task.done));
  try {
    if (created) {
      // Somente o namespace aleatório criado com sucesso nesta execução.
      // Não remove o banco, o esquema original ou dados de outras execuções.
      await query('DROP SCHEMA ' + schema + ' CASCADE;');
      await assertOriginalEmpty();
      assert.equal(await query("SELECT to_regnamespace('" + schema + "') IS NULL;"), 't');
      console.log('Esquema temporário removido; ntc_identity permanece vazio.');
    }
  } finally {
    delete env.PGPASSWORD;
  }
}
