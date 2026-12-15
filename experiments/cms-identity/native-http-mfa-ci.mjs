import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { generateSync, ScureBase32Plugin } from 'otplib';
import { changeNativeAccount } from './native-account-transactions.mjs';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { recoveryDigest } from './native-recovery.mjs';
import { SessionDenied } from './native-session-transactions.mjs';
import { matchNativeTotpStep } from './native-totp.mjs';
import { proveOperationalHttp } from './native-operational-http-ci.mjs';

const loginPath = '/api/users/login';
const logoutPath = '/api/users/logout';
const accessPath = '/api/ntc/access';
const auditPath = '/api/ntc/audit-access';
const navigationPath = '/api/ntc/admin/navigation';
const mfaPath = '/api/ntc/mfa/';

function cookie(result, assurance) {
  assert.equal(result.status, 200);
  assert.equal(result.json.assurance, assurance);
  assert.ok(!result.json.token && !result.json.sid);
  assert.match(result.headers['cache-control'] ?? '', /no-store/i);
  const values = result.headers['set-cookie'] ?? [];
  assert.equal(values.length, 1);
  assert.match(values[0], /^ntc-native-ci-token=[A-Za-z0-9_.-]+;/);
  assert.match(values[0], /;\s*HttpOnly(?:=true)?(?:;|$)/i);
  assert.match(values[0], /;\s*SameSite=Strict(?:;|$)/i);
  assert.ok(!/;\s*Domain=/i.test(values[0]));
  return values[0].split(';', 1)[0];
}

function refused(result, status) {
  assert.equal(result.status, status);
  assert.ok(!result.headers['set-cookie']);
  assert.ok(!result.json?.token && !result.json?.recoveryCodes && !result.json?.uri);
  assert.ok(!Object.hasOwn(result.json ?? {}, 'collections'));
}

function navigation(result, includeUsers) {
  assert.equal(result.status, 200);
  assert.match(result.headers['cache-control'] ?? '', /no-store/i);
  assert.ok(!result.headers['set-cookie']);
  assert.deepEqual(Object.keys(result.json).sort(), ['collections', 'operationsEnabled']);
  assert.equal(result.json.operationsEnabled, false);
  const items = result.json.collections;
  assert.equal(items.length, includeUsers ? 11 : 10);
  const slugs = [
    'categories',
    'entries',
    'equipment',
    'laboratories',
    'media',
    'partners',
    'people',
    'projects',
    'publications',
    'services',
  ];
  if (includeUsers) slugs.push('users');
  assert.deepEqual(items.map(({ slug }) => slug).sort(), slugs.sort());
  for (const item of items) {
    assert.deepEqual(Object.keys(item).sort(), ['columns', 'group', 'slug']);
    assert.ok(typeof item.group === 'string' && item.group.length > 0);
    assert.ok(Array.isArray(item.columns) && item.columns.length > 0);
  }
  return items;
}

const token = (value) => value.slice(value.indexOf('=') + 1);

// Inspeção de teste apenas, não autenticar claims decodificadas.
function claims(value) {
  return JSON.parse(Buffer.from(token(value).split('.')[1], 'base64url').toString('utf8'));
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

async function factor(payload, id) {
  const query =
    'SELECT factor_id, last_step, attempts FROM public.ntc_native_totp WHERE account_id = $1';
  const result = await payload.db.pool.query(query, [id]);
  return result.rows[0];
}

async function recoveryRows(payload, id) {
  const result = await payload.db.pool.query(
    'SELECT digest FROM public.ntc_native_recovery WHERE factor_id = $1 ORDER BY digest',
    [id],
  );
  return result.rows.map((row) => row.digest);
}

async function codes(payload, seed, lastStep, previous = false) {
  for (let i = 0; i < 2; i += 1) {
    const query = 'SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch';
    const result = await payload.db.pool.query(query);
    const epoch = Number(result.rows[0].epoch);
    const step = Math.floor(epoch / 30) - Number(previous && epoch % 30 <= 25);
    const code = generateSync({ secret: seed, epoch: step * 30, digits: 6, period: 30 });
    if (matchNativeTotpStep(seed, code, epoch, lastStep) === step) {
      return code;
    }
    await delay((31 - (epoch % 30)) * 1000);
  }
  throw new Error('Janela da prova MFA indisponível.');
}

async function blocked(holder) {
  for (let i = 0; i < 30; i += 1) {
    await holder.query('SELECT pg_stat_clear_snapshot()');
    const result = await holder.query(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() ' +
        "AND wait_event_type = 'Lock' AND query ILIKE '%ntc_identity_bootstrap%FOR UPDATE%'",
    );
    if (result.rows[0].n >= 2) return;
    await delay(50);
  }
  throw new Error('Concorrência MFA não observada no PostgreSQL.');
}

async function recoveryRace(payload, request, service, first, second, code) {
  const holder = await payload.db.pool.connect();
  let completion;
  let observationError;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT singleton FROM public.ntc_identity_bootstrap FOR UPDATE');
    const calls = Array.from({ length: 50 }, async (_, i) => {
      if (i % 2) {
        const result = await request(mfaPath + 'recover', {
          headers: { Cookie: first },
          data: { code },
        });
        if (result.status === 200) return cookie(result, 'mfa');
        refused(result, 401);
        return null;
      }
      try {
        const result = await service.recover(token(second), code);
        return result ? 'ntc-native-ci-token=' + result.token : null;
      } catch (error) {
        if (error instanceof SessionDenied) return null;
        throw error;
      }
    });
    completion = Promise.allSettled(calls);
    await blocked(holder);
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
  const winners = results.map((result) => result.value).filter(Boolean);
  assert.equal(winners.length, 1);
  return winners[0];
}

// Prova comum a Node HTTP e Next, usando pool separado do transporte.
export async function proveHttpMfa({ payload, request, mfaContext, prefix, verifyNavigation }) {
  const service = createNativeMfaService(payload, mfaContext);
  const editor = await fixture(payload, prefix + '-editor', 'editor');
  const admin = await fixture(payload, prefix + '-admin', 'administrator');
  const author = await fixture(payload, prefix + '-author', 'author');
  const post = (path, current, data = {}) => request(path, { headers: { Cookie: current }, data });
  const login = async (item) => {
    const result = await request(loginPath, { data: item.credentials });
    return cookie(result, 'password');
  };
  const enroll = async (current) => {
    const result = await post(mfaPath + 'enroll', current);
    assert.equal(result.status, 200);
    assert.match(result.headers['cache-control'] ?? '', /no-store/i);
    assert.ok(!result.headers['set-cookie']);
    const uri = new URL(result.json.uri);
    return Buffer.from(new ScureBase32Plugin().decode(uri.searchParams.get('secret')));
  };
  const activate = async (current, seed) => {
    const code = await codes(payload, seed, null, true);
    const result = await post(mfaPath + 'activate', current, { code });
    const elevated = cookie(result, 'mfa');
    assert.equal(result.json.recoveryCodes.length, 8);
    assert.equal(new Set(result.json.recoveryCodes).size, 8);
    return { elevated, batch: result.json.recoveryCodes };
  };

  const primary = await login(editor);
  const other = await login(editor);
  refused(await request(navigationPath), 401);
  refused(await post(navigationPath, primary), 403);
  refused(await post(navigationPath, primary, { role: 'administrator' }), 400);
  refused(await post(navigationPath + '?role=administrator', primary), 404);
  refused(await post(accessPath, primary), 403);
  refused(await post(auditPath, primary), 403);
  refused(await post(accessPath, primary, { assurance: 'mfa' }), 400);
  const foreignOrigin = { Cookie: primary, Origin: 'null' };
  refused(await request(mfaPath + 'enroll', { headers: foreignOrigin }), 403);
  const bearer = { Authorization: 'Bearer ' + token(primary) };
  refused(await request(mfaPath + 'enroll', { headers: bearer }), 403);
  refused(await post(mfaPath + 'enroll', primary + '; ' + primary), 401);
  refused(await post(mfaPath + 'verify', primary, { code: '123456' }), 401);
  const seed = await enroll(primary);
  let adminSeed;
  let authorSeed;
  try {
    refused(await post(mfaPath + 'enroll', other), 401);
    const wrongSession = await codes(payload, seed, null);
    refused(await post(mfaPath + 'activate', other, { code: wrongSession }), 401);
    const { elevated, batch } = await activate(primary, seed);
    assert.notEqual(elevated, primary);
    const oldClaims = claims(primary);
    const newClaims = claims(elevated);
    assert.notEqual(newClaims.sid, oldClaims.sid);
    assert.ok(newClaims.exp <= oldClaims.exp);
    assert.ok(!Object.hasOwn(newClaims, 'mfa_factor'));
    assert.ok(!Object.hasOwn(newClaims, 'assurance'));
    assert.ok(!Object.hasOwn(newClaims, 'role'));
    refused(await post(navigationPath, primary), 401);
    refused(await post(navigationPath, other), 403);
    refused(await post(accessPath, primary), 401);
    refused(await post(accessPath, other), 403);
    assert.equal((await post(accessPath, elevated)).status, 200);
    const editorNavigation = navigation(await post(navigationPath, elevated), false);
    refused(await post(auditPath, elevated), 403);
    const firstFactor = await factor(payload, editor.id);
    const digests = batch.map((code) => recoveryDigest(firstFactor.factor_id, code)).sort();
    assert.deepEqual(await recoveryRows(payload, firstFactor.factor_id), digests);
    assert.ok(digests.every((digest) => !batch.includes(digest)));
    const visible = await payload.findByID({ collection: 'users', id: editor.id });
    assert.ok(!JSON.stringify(visible).includes(firstFactor.factor_id));
    const aged = await login(editor);
    const age = "UPDATE public.users_sessions SET created_at = now() - interval '6 minutes'";
    await payload.db.pool.query(age + ' WHERE id = $1', [claims(aged).sid]);
    refused(await post(mfaPath + 'recover', aged, { code: batch[0] }), 401);
    assert.deepEqual(await recoveryRows(payload, firstFactor.factor_id), digests);
    assert.equal((await post(logoutPath, aged)).status, 200);

    // Abrir outras sessões não pode apagar assurance da sessão elevada.
    const second = await login(editor);
    assert.equal((await post(accessPath, elevated)).status, 200);
    refused(await post(accessPath, second), 403);
    console.log('OK: MFA rotacionou SID; cookie de senha anterior revogado, demais isolados.');

    // Forçar falha de rotação após DELETE do recovery, antes do COMMIT.
    await payload.db.pool.query(`
      CREATE FUNCTION public.ntc_mfa_fail_rotation() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Falha sintética de rotação'; END;
      $$;
      CREATE TRIGGER ntc_mfa_fail_rotation BEFORE UPDATE OF id ON public.users_sessions
      FOR EACH ROW WHEN (OLD.id IS DISTINCT FROM NEW.id)
      EXECUTE FUNCTION public.ntc_mfa_fail_rotation();
    `);
    try {
      refused(await post(mfaPath + 'recover', second, { code: batch[0] }), 500);
      assert.deepEqual(await recoveryRows(payload, firstFactor.factor_id), digests);
      refused(await post(accessPath, second), 403);
    } finally {
      await payload.db.pool.query(`
        DROP TRIGGER ntc_mfa_fail_rotation ON public.users_sessions;
        DROP FUNCTION public.ntc_mfa_fail_rotation();
      `);
    }
    const winner = await recoveryRace(payload, request, service, second, other, batch[0]);
    assert.equal((await post(accessPath, winner)).status, 200);
    assert.equal((await recoveryRows(payload, firstFactor.factor_id)).length, 7);
    const usedDigest = recoveryDigest(firstFactor.factor_id, batch[0]);
    assert.ok(!(await recoveryRows(payload, firstFactor.factor_id)).includes(usedDigest));
    const afterRecovery = await factor(payload, editor.id);
    assert.equal(Number(afterRecovery.last_step), Number(firstFactor.last_step));
    console.log('OK: recovery 50 chamadas, um vencedor e 49 recusas; rollback preservou código.');

    // Fixture avança apenas a expiração do bloqueio; não o relógio do serviço.
    const unlock = "UPDATE public.ntc_native_totp SET locked_until = now() - interval '1 second'";
    const unlockAccount = unlock + ' WHERE account_id = $1 AND locked_until IS NOT NULL';
    await payload.db.pool.query(unlockAccount, [editor.id]);
    const fresh = await login(editor);
    const state = await factor(payload, editor.id);
    const next = await codes(payload, seed, Number(state.last_step));
    const regenerated = await post(mfaPath + 'regenerate', fresh, { code: next });
    const current = cookie(regenerated, 'mfa');
    const replacement = regenerated.json.recoveryCodes;
    assert.equal(replacement.length, 8);
    assert.ok(replacement.every((code) => !batch.includes(code)));
    const newDigests = replacement.map((code) => recoveryDigest(state.factor_id, code)).sort();
    assert.deepEqual(await recoveryRows(payload, state.factor_id), newDigests);
    for (const revoked of [fresh, elevated, winner, other, second]) {
      refused(await post(accessPath, revoked), 401);
    }
    const nextPassword = await login(editor);
    refused(await post(mfaPath + 'recover', nextPassword, { code: batch[1] }), 401);
    const recovery = await post(mfaPath + 'recover', nextPassword, { code: replacement[0] });
    const restored = cookie(recovery, 'mfa');
    assert.equal((await post(accessPath, restored)).status, 200);
    refused(await post(auditPath, restored), 403);
    console.log('OK: regeneração por TOTP invalidou lotes e sessões anteriores.');

    const adminPassword = await login(admin);
    adminSeed = await enroll(adminPassword);
    const adminMfa = await activate(adminPassword, adminSeed);
    assert.equal((await post(auditPath, adminMfa.elevated)).status, 200);
    const adminNext = await login(admin);
    const adminFactor = await factor(payload, admin.id);
    const adminCode = await codes(payload, adminSeed, Number(adminFactor.last_step));
    const verified = await post(mfaPath + 'verify', adminNext, { code: adminCode });
    const adminCurrent = cookie(verified, 'mfa');
    assert.equal((await post(auditPath, adminCurrent)).status, 200);
    assert.ok(!verified.json.recoveryCodes);
    navigation(await post(navigationPath, adminCurrent), true);

    const authorPassword = await login(author);
    authorSeed = await enroll(authorPassword);
    const authorMfa = await activate(authorPassword, authorSeed);
    assert.equal((await post(accessPath, authorMfa.elevated)).status, 200);
    assert.deepEqual(
      navigation(await post(navigationPath, authorMfa.elevated), false),
      editorNavigation,
    );
    refused(await post(auditPath, authorMfa.elevated), 403);
    if (verifyNavigation) {
      // Sessão de senha recém-emitida, sem elevar ou modificar o fator.
      const passwordOnly = await login(author);
      // Sessão MFA adicional, descartável, exclusiva da prova de expiração visual.
      const expiryPassword = await login(admin);
      const expiryFactor = await factor(payload, admin.id);
      const expiryCode = await codes(payload, adminSeed, Number(expiryFactor.last_step));
      const expiryCookie = cookie(await post(mfaPath + 'verify', expiryPassword, { code: expiryCode }), 'mfa');
      const expirySid = claims(expiryCookie).sid;
      await verifyNavigation({
        password: passwordOnly,
        administrator: adminCurrent,
        administratorOther: adminMfa.elevated,
        expiryCookie,
        expireEditorialSession: async () => {
          const aged = await payload.db.pool.query(
            `UPDATE public.users_sessions SET mfa_seen = now() - interval '31 minutes'
            WHERE id = $1 AND _parent_id = $2 AND mfa_factor IS NOT NULL
              AND current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc'
            RETURNING id`,
            [expirySid, admin.id],
          );
          assert.equal(aged.rowCount, 1);
        },
        editor: restored,
        author: authorMfa.elevated,
        owners: { administrator: admin.id, editor: editor.id, author: author.id },
      });
      assert.equal((await post(logoutPath, passwordOnly)).status, 200);
    }
    const authorToken = token(authorMfa.elevated);
    const owned = { ownerId: author.id };
    let effects = 0;
    const effect = async (client, actor) => {
      assert.equal(actor.id, author.id);
      const result = await client.query('SELECT current_database() AS name');
      assert.equal(result.rows[0].name, 'ntc_cms_poc');
      effects += 1;
      return true;
    };
    assert.equal(await service.authorize(authorToken, 'draft.update', owned, effect), true);
    const foreign = { ownerId: editor.id };
    assert.equal(await service.authorize(authorToken, 'draft.update', foreign, effect), false);
    assert.equal(effects, 1);
    assert.equal(await service.authorize(authorToken, 'content.publish'), false);

    // Mesmo com MFA, endpoints não integrados continuam fechados.
    for (const path of [
      '/api/users/refresh-token',
      '/api/users/forgot-password',
      '/api/users/reset-password',
      '/api/users/me',
      '/api/users',
      '/api/graphql',
      '/admin',
    ]) {
      refused(await post(path, adminCurrent), 404);
    }
    refused(await post(mfaPath + 'recover?bypass=true', adminCurrent, { code: batch[0] }), 404);
    const suspended = {
      actorId: admin.id,
      targetId: editor.id,
      field: 'status',
      value: 'suspended',
    };
    assert.equal((await changeNativeAccount(payload, suspended, true)).changed, true);
    refused(await post(navigationPath, restored), 401);
    if (verifyNavigation) {
      const content = { collection: 'entries', after: 0 };
      const denied = await post('/api/ntc/admin/content', restored, content);
      refused(denied, 401);
      assert.ok(!Object.hasOwn(denied.json ?? {}, 'docs'));
      const draft = await post('/api/ntc/admin/drafts', restored, {
        command: 'get',
        slug: 'managed-ui-ci',
      });
      refused(draft, 401);
    }
    refused(await post(accessPath, restored), 401);
    refused(await post(accessPath, current), 401);
    await changeNativeAccount(payload, { ...suspended, value: 'active' }, true);
    const reactivated = await login(editor);
    refused(await post(navigationPath, reactivated), 403);
    refused(await post(accessPath, reactivated), 403);
    assert.equal((await post(logoutPath, reactivated)).status, 200);
    assert.equal((await post(logoutPath, adminCurrent)).status, 200);
    refused(await post(navigationPath, adminCurrent), 401);
    if (verifyNavigation) {
      const content = { collection: 'entries', after: 0 };
      const denied = await post('/api/ntc/admin/content', adminCurrent, content);
      refused(denied, 401);
      assert.ok(!Object.hasOwn(denied.json ?? {}, 'docs'));
      const draft = await post('/api/ntc/admin/drafts', adminCurrent, {
        command: 'get',
        slug: 'managed-ui-ci',
      });
      refused(draft, 401);
    }
    refused(await post(accessPath, adminCurrent), 401);
    console.log('OK: navegação por RBAC e MFA, sem liberar operações genéricas.');
    console.log('OK: RBAC, suspensão, logout e rotas não integradas permanecem protegidos.');
    const operational = {
      payload,
      request,
      mfaContext,
      author,
      cookie: authorMfa.elevated,
      sid: claims(authorMfa.elevated).sid,
      service,
      login,
      draftSessionProof: Boolean(verifyNavigation),
    };
    await proveOperationalHttp(operational);
  } finally {
    seed.fill(0);
    adminSeed?.fill(0);
    authorSeed?.fill(0);
  }
  for (const item of [editor, admin, author]) {
    await payload.delete({ collection: 'users', id: item.id, overrideAccess: true });
  }
  const query = 'SELECT count(*)::int AS n FROM public.ntc_native_recovery';
  const count = await payload.db.pool.query(query);
  assert.equal(count.rows[0].n, 0);
  console.log('OK: nenhuma recuperação residual após exclusão de contas sintéticas.');
}
