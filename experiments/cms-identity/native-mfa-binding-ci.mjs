import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, getPayload } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeMfaProbeBoundary } from './native-mfa-binding-boundary.mjs';
import { changeNativeAccount } from './native-account-transactions.mjs';
import {
  inspectNativeSession,
  loginNativeSession,
  logoutNativeSession,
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
  throw new Error('Prova de vínculo MFA exclusiva do CI hospedado.');
}

const { connectionString } = readProbeEnvironment();
let payload;
let stage = 'inicialização';

async function fixture(prefix, role) {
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

async function sessions(id) {
  const query = 'SELECT id, binding_probe FROM public.users_sessions WHERE _parent_id = $1';
  const result = await payload.db.pool.query(query, [id]);
  return result.rows;
}

async function auxiliaryCount() {
  const query = 'SELECT count(*)::int AS n FROM public.ntc_mfa_binding_probe';
  const result = await payload.db.pool.query(query);
  return result.rows[0].n;
}

async function attachMarker(id, marker) {
  const query = 'UPDATE public.users_sessions SET binding_probe = $1 WHERE id = $2';
  const result = await payload.db.pool.query(query, [marker, id]);
  assert.equal(result.rowCount, 1);
  const insert = 'INSERT INTO public.ntc_mfa_binding_probe(session_id, marker) VALUES ($1, $2)';
  await payload.db.pool.query(insert, [id, marker]);
}

function assertNoMarker(token, marker) {
  // Somente inspeção de conteúdo: não verificar nem confiar em claims decodificadas.
  const decoded = Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
  assert.ok(!decoded.includes(marker));
  assert.ok(!decoded.includes('binding_probe'));
}

try {
  payload = await getPayload({
    key: 'mfa-binding-probe',
    config: buildConfig({
      ...createNativeMfaProbeBoundary(),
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

  stage = 'contrato de configuração';
  const users = payload.collections.users.config;
  const field = users.fields.find((item) => item.name === 'sessions');
  assert.ok(field);
  assert.equal(field.type, 'array');
  const names = field.fields.map((item) => item.name).sort();
  assert.deepEqual(names, ['binding_probe', 'createdAt', 'expiresAt', 'id']);
  const probe = field.fields.find((item) => item.name === 'binding_probe');
  assert.equal(probe.hidden, true);
  assert.equal(probe.saveToJWT, false);
  for (const action of ['read', 'create', 'update']) {
    assert.equal(await probe.access[action]({}), false);
  }
  assert.equal(await field.access.update({}), false);
  assert.equal(payload.config.admin.disable, true);
  assert.equal(payload.config.graphQL.disable, true);
  assert.equal(users.endpoints, false);
  const columns = Object.values(payload.db.rawTables.users_sessions.columns);
  assert.ok(columns.some((column) => column.name === 'binding_probe'));
  console.log('OK: extensão de sessão preservou campos nativos e fronteira fechada.');

  stage = 'fixtures e primeiro login';
  assert.equal((await payload.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  const administrator = await fixture('mfa-probe-admin-ci', 'administrator');
  const editor = await fixture('mfa-probe-editor-ci', 'editor');
  const first = await loginNativeSession(payload, editor.credentials);
  const rows = await sessions(editor.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].binding_probe, null);
  const firstId = rows[0].id;
  const marker = randomBytes(16).toString('hex');
  await attachMarker(firstId, marker);
  assert.equal(await auxiliaryCount(), 1);

  stage = 'segundo login e reescrita nativa';
  const second = await loginNativeSession(payload, editor.credentials);
  const afterLogin = await sessions(editor.id);
  assert.equal(afterLogin.length, 2);
  const preserved = afterLogin.find((row) => row.id === firstId);
  const newRow = afterLogin.find((row) => row.id !== firstId);
  assert.ok(preserved?.binding_probe === marker);
  assert.equal(newRow.binding_probe, null);
  // O adapter apaga e reinsere arrays: o FK CASCADE perde o marcador auxiliar.
  assert.equal(await auxiliaryCount(), 0);
  const expected = { id: editor.id, role: 'editor', assurance: 'password' };
  assert.deepEqual(await inspectNativeSession(payload, first.token), expected);
  assert.deepEqual(await inspectNativeSession(payload, second.token), expected);
  assertNoMarker(first.token, marker);
  assertNoMarker(second.token, marker);
  const visible = await payload.findByID({
    collection: 'users',
    id: editor.id,
    overrideAccess: true,
    showHiddenFields: false,
  });
  assert.ok(!JSON.stringify(visible).includes(marker));
  console.log('OK: marcador nativo preservado; CASCADE auxiliar perdeu vínculo em login.');

  stage = 'isolamento e logout de outra sessão';
  const other = await loginNativeSession(payload, administrator.credentials);
  assert.equal((await sessions(administrator.id))[0].binding_probe, null);
  assert.equal(await logoutNativeSession(payload, second.token), true);
  const afterLogout = await sessions(editor.id);
  assert.equal(afterLogout.length, 1);
  assert.equal(afterLogout[0].id, firstId);
  assert.ok(afterLogout[0].binding_probe === marker);
  assert.equal(await inspectNativeSession(payload, second.token), null);
  assert.deepEqual(await inspectNativeSession(payload, first.token), expected);
  console.log('OK: logout seletivo preservou marcador da sessão remanescente.');

  stage = 'suspensão e reativação';
  const input = {
    actorId: administrator.id,
    targetId: editor.id,
    field: 'status',
    value: 'suspended',
  };
  assert.equal((await changeNativeAccount(payload, input)).revokedSessions, 1);
  assert.equal((await sessions(editor.id)).length, 0);
  assert.equal(await inspectNativeSession(payload, first.token), null);
  await changeNativeAccount(payload, { ...input, value: 'active' });
  const reactivated = await loginNativeSession(payload, editor.credentials);
  const fresh = await sessions(editor.id);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].binding_probe, null);
  assert.notEqual(fresh[0].id, firstId);
  assert.deepEqual(await inspectNativeSession(payload, reactivated.token), expected);
  assert.equal(await inspectNativeSession(payload, first.token), null);
  assert.equal(await logoutNativeSession(payload, reactivated.token), true);
  assert.equal(await logoutNativeSession(payload, other.token), true);

  stage = 'limpeza';
  for (const item of [administrator, editor]) {
    await payload.delete({ collection: 'users', id: item.id, overrideAccess: true });
  }
  assert.equal((await payload.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  assert.equal(await auxiliaryCount(), 0);
  assert.equal(Object.keys(payload.db.sessions).length, 0);
  console.log('OK: vínculo não se transfere para novas sessões; nenhuma confirmação MFA emitida.');
} catch (error) {
  console.error('Falha na prova de vínculo MFA: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  if (payload) {
    try {
      await payload.destroy();
    } catch (error) {
      console.error('Falha no encerramento: ' + describeNativeFailure(error));
      process.exitCode = 1;
    }
  }
}
