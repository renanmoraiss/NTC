import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { changeNativeAccount } from './native-account-transactions.mjs';

const loginPath = '/api/users/login';
const logoutPath = '/api/users/logout';

function successfulLogin(result) {
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { assurance: 'password' });
  const cookies = result.headers['set-cookie'] ?? [];
  assert.equal(cookies.length, 1);
  assert.match(cookies[0], /^ntc-native-ci-token=[A-Za-z0-9_.-]+;/);
  assert.match(cookies[0], /;\s*HttpOnly(?:=true)?(?:;|$)/i);
  assert.match(cookies[0], /;\s*SameSite=Strict(?:;|$)/i);
  assert.match(cookies[0], /;\s*Path=\/(?:;|$)/i);
  assert.ok(!/;\s*Domain=/i.test(cookies[0]));
  return cookies[0].split(';', 1)[0];
}

function refused(result) {
  assert.equal(result.status, 401);
  assert.deepEqual(result.json, { error: 'authentication_failed' });
  assert.ok(!result.headers['set-cookie']);
}

async function sessions(payload, id) {
  const query = 'SELECT count(*)::int AS n FROM public.users_sessions WHERE _parent_id = $1';
  const result = await payload.db.pool.query(query, [id]);
  return result.rows[0].n;
}

async function waitBlocked(holder, count) {
  for (let i = 0; i < 30; i += 1) {
    await holder.query('SELECT pg_stat_clear_snapshot()');
    const result = await holder.query(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() ' +
        "AND wait_event_type = 'Lock' AND query ILIKE '%ntc_identity_bootstrap%FOR UPDATE%'",
    );
    if (result.rows[0].n >= count) return;
    await delay(50);
  }
  throw new Error('Disputa HTTP no PostgreSQL não observada.');
}

// A autoridade de alteração de contas é uma fixture interna; nenhuma rota administrativa.
export async function proveHttpSessions({ payload, request, actorId, prefix }) {
  const data = {
    email: prefix + '-editor@example.invalid',
    password: randomBytes(32).toString('hex'),
  };
  const editor = await payload.create({
    collection: 'users',
    data: { ...data, role: 'editor', status: 'active' },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const stored = await payload.findByID({
    collection: 'users',
    id: editor.id,
    showHiddenFields: true,
    overrideAccess: true,
  });
  const verification = { collection: 'users', token: stored._verificationToken };
  assert.equal(await payload.verifyEmail(verification), true);
  const change = (field, value) => {
    const input = { actorId, targetId: editor.id, field, value };
    return changeNativeAccount(payload, input, true);
  };
  const login = () => request(loginPath, { data });
  const logout = (cookie) => request(logoutPath, { headers: { Cookie: cookie } });

  const first = successfulLogin(await login());
  const second = successfulLogin(await login());
  assert.equal(await sessions(payload, editor.id), 2);
  refused(await logout(first + '; ' + second));
  refused(await logout(first + '; ' + first));
  refused(await logout('ntc-native-ci-token='));
  refused(await logout('ntc-native-ci-token=invalid'));
  const bearer = { Authorization: 'Bearer ' + first.split('=')[1] };
  const bypass = await request(logoutPath, { headers: bearer });
  assert.equal(bypass.status, 403);
  assert.ok(!bypass.headers['set-cookie']);
  assert.equal(await sessions(payload, editor.id), 2);
  console.log('OK: cookies duplicados, inválidos e Bearer externo recusados.');

  const [issued, removed] = await Promise.all([login(), logout(first)]);
  const third = successfulLogin(issued);
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.json, { signedOut: true });
  refused(await logout(first));
  assert.equal(await sessions(payload, editor.id), 2);
  console.log('OK: login e logout HTTP concorrentes preservaram as demais sessões.');

  // Observar a requisição HTTP e a alteração administrativa esperando o mesmo lock.
  const holder = await payload.db.pool.connect();
  const tasks = [];
  let observationError;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT singleton FROM public.ntc_identity_bootstrap FOR UPDATE');
    tasks.push(Promise.allSettled([login()]));
    await waitBlocked(holder, 1);
    tasks.push(Promise.allSettled([change('status', 'suspended')]));
    await waitBlocked(holder, 2);
  } catch (error) {
    observationError = error;
  } finally {
    try {
      await holder.query('ROLLBACK');
    } finally {
      holder.release();
    }
  }
  const results = (await Promise.all(tasks)).flat();
  if (observationError) throw observationError;
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'fulfilled');
  assert.equal(results[1].value.changed, true);
  const racingLogin = results[0].value;
  if (racingLogin.status === 200) {
    refused(await logout(successfulLogin(racingLogin)));
  } else {
    refused(racingLogin);
  }
  assert.equal(await sessions(payload, editor.id), 0);
  refused(await logout(second));
  refused(await logout(third));

  const denied = await Promise.all(Array.from({ length: 10 }, () => login()));
  for (const result of denied) refused(result);
  assert.equal(await sessions(payload, editor.id), 0);
  console.log('OK: disputa HTTP observada, suspensão e 10 logins recusados.');

  await change('status', 'active');
  const reactivated = successfulLogin(await login());
  refused(await logout(second));
  await change('role', 'author');
  refused(await logout(reactivated));
  const current = successfulLogin(await login());
  const expire = "UPDATE public.users_sessions SET expires_at = now() - interval '1 second'";
  await payload.db.pool.query(expire + ' WHERE _parent_id = $1', [editor.id]);
  refused(await logout(current));
  const renewed = successfulLogin(await login());
  assert.equal(await sessions(payload, editor.id), 1);
  assert.equal((await logout(renewed)).status, 200);
  refused(await logout(renewed));
  assert.equal(await sessions(payload, editor.id), 0);
  await payload.delete({ collection: 'users', id: editor.id, overrideAccess: true });
  console.log('OK: HTTP cooperante, cookies ambíguos recusados e revogação confirmada.');
}
