import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import { describeNativeFailure } from './native-auth-diagnostics.mts';
import { createNativeIdentityBoundary, permitsNativeAction } from './native-identity-boundary.mts';

test('03B: configuração sanitizada tem identidade única e acesso fechado', async () => {
  const boundary = createNativeIdentityBoundary();
  const config = await buildConfig({
    ...boundary,
    db: postgresAdapter({
      pool: {
        host: '127.0.0.1',
        port: 1,
        database: 'ntc_native_config_only',
        user: 'ntc_native_no_login',
      },
      push: false,
      disableCreateDatabase: true,
    }),
    secret: randomBytes(32).toString('hex'),
    telemetry: false,
    typescript: { autoGenerate: false },
  });
  assert.equal(config.admin.disable, true);
  assert.equal(config.admin.user, 'users');
  assert.equal(config.graphQL.disable, true);
  assert.deepEqual(
    config.collections.filter((item) => item.auth).map((item) => item.slug),
    ['users'],
  );
  const users = config.collections.find((item) => item.slug === 'users');
  assert.equal(users.endpoints, false);
  // Payload 3.94.2 enables local auth when this option is absent.
  assert.equal(users.auth.disableLocalStrategy ?? false, false);
  assert.equal(users.auth.useAPIKey, false);
  assert.equal(users.auth.useSessions, true);
  assert.ok(users.auth.verify);
  assert.equal(users.auth.maxLoginAttempts, 5);
  assert.equal(users.auth.lockTime, 900000);
  assert.equal(users.auth.tokenExpiration, 28800);
  const req = { user: { id: 1, role: 'administrator', status: 'active', assurance: 'mfa' } };
  for (const action of ['admin', 'create', 'read', 'update', 'delete', 'unlock', 'readVersions']) {
    assert.equal(await users.access[action]({ req }), false, action);
  }
  for (const name of ['role', 'status']) {
    const field = users.fields.find((item) => item.name === name);
    assert.ok(field);
    assert.equal(field.required, true);
    assert.equal(field.saveToJWT, false);
    assert.equal(await field.access.create({ req }), false);
    assert.equal(await field.access.update({ req }), false);
  }
});

const actor = (role) => ({ id: 1, role, status: 'active', assurance: 'mfa' });

const matrix = [
  ['admin.access', [true, true, true]],
  ['account.invite', [true, false, false]],
  ['account.change-role', [true, false, false]],
  ['account.suspend', [true, false, false]],
  ['session.revoke-other', [true, false, false]],
  ['audit.read', [true, false, false]],
  ['draft.create', [true, true, true]],
  ['media.ingest', [true, true, true]],
  ['media.decide', [true, true, false]],
  ['draft.read', [true, true, false]],
  ['draft.update', [true, true, false]],
  ['draft.submit', [true, true, false]],
  ['review.decide', [true, true, false]],
  ['content.publish', [true, true, false]],
  ['unknown', [false, false, false]],
];

for (const [action, expected] of matrix) {
  test('03B: matriz por papel — ' + action, () => {
    const roles = ['administrator', 'editor', 'author'];
    assert.deepEqual(
      roles.map((role) => permitsNativeAction(actor(role), action, { ownerId: 2 })),
      expected,
    );
  });
}

test('03B: autoria exige identificador válido e comparação estrita', () => {
  for (const action of ['draft.read', 'draft.update', 'draft.submit']) {
    assert.equal(permitsNativeAction(actor('author'), action, { ownerId: 1 }), true);
    for (const ownerId of ['1', '', 0, null, undefined]) {
      assert.equal(permitsNativeAction(actor('author'), action, { ownerId }), false);
    }
    assert.equal(permitsNativeAction(actor('administrator'), action), false);
  }
});

test('03B: toda ação exige estado ativo e confirmação MFA revalidada', () => {
  const invalid = [
    null,
    { ...actor('administrator'), assurance: 'password' },
    { ...actor('administrator'), assurance: undefined },
    { ...actor('administrator'), status: 'suspended' },
    { ...actor('administrator'), role: 'unknown' },
    { ...actor('administrator'), id: 0 },
  ];
  for (const subject of invalid) {
    for (const [action] of matrix) {
      assert.equal(permitsNativeAction(subject, action, { ownerId: 1 }), false);
    }
  }
});

test('03B: configurações são independentes, sem alteração da matriz por opções mutáveis', () => {
  const first = createNativeIdentityBoundary();
  first.collections[0].fields[0].options.push('unknown');
  const next = createNativeIdentityBoundary();
  assert.deepEqual(next.collections[0].fields[0].options, ['administrator', 'editor', 'author']);
  assert.equal(permitsNativeAction(actor('unknown'), 'admin.access'), false);
});

test('03B: fixture SQL possui delimitadores PL/pgSQL completos e idênticos', () => {
  const sql = readFileSync(new URL('./native-identity-ci.sql', import.meta.url), 'utf8');
  const tag = '$ntc_fixture$';
  assert.equal(sql.split(tag).length, 3);
  assert.ok(sql.includes('DO ' + tag + '\nBEGIN\n'));
  assert.ok(sql.includes('END;\n' + tag + ';\n'));
  assert.ok(sql.startsWith('-- Exclusivo do banco efêmero'));
  assert.ok(sql.trimEnd().endsWith('COMMIT;'));
});

test('03B: fixture SQL usa o nome físico do token na versão fixada', () => {
  const sql = readFileSync(new URL('./native-identity-ci.sql', import.meta.url), 'utf8');
  assert.match(sql, /ADD COLUMN _verificationtoken varchar;/);
  assert.doesNotMatch(sql, /_verification_token/);
});

test('03B: diagnóstico preserva SQLSTATE conhecido e omite dados de erro', () => {
  const cause = {
    name: 'DatabaseError',
    code: '42703',
    message: 'synthetic-sensitive-value',
    query: 'synthetic-sensitive-value',
  };
  const error = { name: 'DrizzleQueryError', cause, detail: 'synthetic-sensitive-value' };
  assert.equal(
    describeNativeFailure(error),
    'DrizzleQueryError/unknown/unknown -> DatabaseError/42703/unknown',
  );
  assert.equal(
    describeNativeFailure({ name: 'arbitrary', code: 'secret', status: 'secret' }),
    'unknown/unknown/unknown',
  );
  cause.cause = cause;
  assert.equal(describeNativeFailure(cause), 'DatabaseError/42703/unknown');
});

test('retirada manual de mídia exige revisor, inclusive para mídia própria', () => {
  for (const role of ['administrator', 'editor', 'author']) {
    assert.equal(
      permitsNativeAction(actor(role), 'media.decide', { ownerId: 1 }),
      role !== 'author',
    );
    assert.equal(permitsNativeAction(actor(role), 'media.decide'), false);
  }
});
