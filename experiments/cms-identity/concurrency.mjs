import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const database = 'ntc_cms_identity_poc';
const [flag, psql] = process.argv.slice(2);
if (
  process.argv.length !== 4 ||
  flag !== '--local-poc' ||
  !psql ||
  !process.env.PGPASSWORD ||
  process.env.CI ||
  process.env.VERCEL
) {
  throw new Error('Teste local explícito exige caminho do psql e credencial em memória.');
}

const runId = randomBytes(8).toString('hex');
const schema = 'ntc_identity_test_' + runId;
const migration = readFileSync(new URL('./sql/001_identity.sql', import.meta.url), 'utf8');
assert.ok(migration.includes('CREATE SCHEMA ntc_identity;'));
const isolatedMigration = migration.replace(/\bntc_identity\b/g, schema);
assert.ok(!/\bntc_identity\b/.test(isolatedMigration));
const guard = migration.slice(migration.indexOf('DO $guard$'), migration.indexOf('CREATE SCHEMA'));
assert.ok(guard.startsWith('DO $guard$') && guard.includes('$guard$;'));

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
env.PGPASSWORD = process.env.PGPASSWORD;
delete process.env.PGPASSWORD;
env.PGCONNECT_TIMEOUT = '5';
env.PGCLIENTENCODING = 'UTF8';
const children = new Set();

function start(name, sql, keepOpen = false) {
  const child = spawn(
    psql,
    [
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

async function race(first, second, { rollback = false, state, message } = {}) {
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
      'SELECT (SELECT count(*) FROM ntc_identity.accounts) = 0 AND EXISTS (SELECT 1 FROM ntc_identity.control WHERE singleton AND NOT initialized AND active_administrators = 0);',
    ),
    't',
    'O esquema original deve estar vazio; não alterar dados existentes.',
  );
}

let created = false;
try {
  await query(guard);
  await assertOriginalEmpty();
  console.log('Esquema de teste exclusivo: ' + schema);
  await query(isolatedMigration);
  created = true;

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
  console.log('5/5 cenários concorrentes aprovados.');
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
