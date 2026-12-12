import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { accountLimit, accountScope, originLimit } from './native-admission.mjs';

const access = '/api/ntc/access';
const revoke = '/api/ntc/sessions/revoke-others';

async function sessionRow(payload, sid) {
  const result = await payload.db.pool.query(
    'SELECT mfa_seen, expires_at FROM public.users_sessions WHERE id = $1',
    [sid],
  );
  return result.rows[0];
}

async function stableWindow(payload) {
  const query = 'SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch';
  const result = await payload.db.pool.query(query);
  const epoch = Number(result.rows[0].epoch);
  const left = 300 - (epoch % 300);
  if (left < 10) await delay((left + 1) * 1000);
}

export async function proveOperationalHttp({
  payload,
  request,
  mfaContext,
  author,
  cookie,
  sid,
  service,
  login,
}) {
  const post = (path, current, data = {}) => request(path, { headers: { Cookie: current }, data });
  const pool = payload.db.pool;

  // O usuário de aplicação não é proprietário nem leitor da trilha de auditoria.
  for (const query of [
    'SELECT * FROM ntc_security.events',
    "UPDATE ntc_security.events SET outcome = 'error'",
    'DELETE FROM ntc_security.events',
    'TRUNCATE ntc_security.events',
    'ALTER TABLE ntc_security.events ADD COLUMN bypass text',
  ]) {
    await assert.rejects(pool.query(query), { code: '42501' });
  }
  const original = await sessionRow(payload, sid);
  const token = cookie.slice(cookie.indexOf('=') + 1);
  await assert.rejects(
    service.authorize(token, 'admin.access', undefined, async (client) => {
      await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
      const query = "UPDATE public.users_sessions SET mfa_seen = now() - interval '1 minute'";
      await client.query(query + ' WHERE id = $1', [sid]);
      return true;
    }),
    { code: 'P0001' },
  );
  assert.deepEqual(await sessionRow(payload, sid), original);
  console.log('OK: auditoria sem leitura/alteração pela aplicação; falha provocou rollback.');

  const other = await login(author);
  const noMfa = await post(revoke, other);
  assert.equal(noMfa.status, 403);
  const revoked = await post(revoke, cookie);
  assert.equal(revoked.status, 200);
  assert.deepEqual(revoked.json, { revoked: 1 });
  assert.equal((await post(access, other)).status, 401);
  const age = "UPDATE public.users_sessions SET mfa_seen = now() - interval '29 minutes'";
  await pool.query(age + ' WHERE id = $1', [sid]);
  assert.equal((await post(access, cookie)).status, 200);
  const refreshed = await sessionRow(payload, sid);
  assert.ok(refreshed.mfa_seen > original.mfa_seen);
  assert.deepEqual(refreshed.expires_at, original.expires_at);
  const expire = "UPDATE public.users_sessions SET mfa_seen = now() - interval '31 minutes'";
  await pool.query(expire + ' WHERE id = $1', [sid]);
  assert.equal((await post(access, cookie)).status, 403);
  assert.equal(await sessionRow(payload, sid), undefined);
  assert.equal((await post(access, cookie)).status, 401);
  console.log('OK: revogação das demais sessões e inatividade sem estender validade absoluta.');

  // Requisições reais: conta inexistente não pode contornar limite por caixa ou espaços.
  await stableWindow(payload);
  const email = 'rate-probe@example.invalid';
  const credentials = { email, password: 'synthetic-invalid' };
  const calls = Array.from({ length: accountLimit + 1 }, (_, i) => {
    const data = { ...credentials, email: i % 2 ? email.toUpperCase() : ' ' + email + ' ' };
    return request('/api/users/login', { data });
  });
  const results = await Promise.all(calls);
  assert.equal(results.filter((result) => result.status === 401).length, accountLimit);
  assert.equal(results.filter((result) => result.status === 429).length, 1);
  assert.ok(results.every((result) => !result.headers['set-cookie']));
  const scope = accountScope(mfaContext.admissionKey, email);
  const query = 'SELECT hits FROM ntc_security.admission WHERE scope = $1';
  const account = await pool.query(query, [scope]);
  assert.equal(account.rows[0].hits, accountLimit);

  // Preparar o penúltimo contador na fixture, sem enviar centenas de requisições.
  await stableWindow(payload);
  const prime = `UPDATE ntc_security.admission SET hits = $1,
    window_id = floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
    WHERE scope = 'loopback'`;
  assert.equal((await pool.query(prime, [originLimit - 1])).rowCount, 1);
  const origin = await Promise.all([
    post(access, cookie),
    request(access, { headers: { Cookie: cookie, 'X-Forwarded-For': '192.0.2.1' } }),
  ]);
  assert.deepEqual(origin.map((result) => result.status).sort(), [401, 429]);
  assert.ok(origin.every((result) => !result.headers['set-cookie']));
  const originQuery = "SELECT hits FROM ntc_security.admission WHERE scope = 'loopback'";
  const bucket = await pool.query(originQuery);
  assert.equal(bucket.rows[0].hits, originLimit);
  console.log('OK: admissão por conta e origem persistida, 429 sem emissão de sessão.');
}
