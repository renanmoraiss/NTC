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

// Somente na fixture descartável, entre provas sem requisições pendentes.
// Não alterar limites nem relógio do runtime; controlar o estado inicial de cada prova.
async function primeOriginProbe(payload, hits) {
  assert.ok(Number.isInteger(hits) && hits > 0 && hits < originLimit);
  await stableWindow(payload);
  const result = await payload.db.pool.query(
    `UPDATE ntc_security.admission SET hits = $1,
      window_id = floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
    WHERE scope = 'loopback'
      AND current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc'
    RETURNING window_id, hits`,
    [hits],
  );
  assert.equal(result.rowCount, 1);
  assert.equal(result.rows[0].hits, hits);
  return result.rows[0].window_id;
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
  draftSessionProof = false,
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
  const draftPath = '/api/ntc/admin/drafts';
  const draftCheck = { command: 'session-check' };
  let bound;
  if (draftSessionProof) {
    const result = await post(draftPath, cookie, draftCheck);
    assert.equal(result.status, 200);
    assert.ok(/^[a-f0-9]{64}$/.test(result.json.binding ?? ''));
    assert.ok(result.headers['x-ntc-draft-session'] === result.json.binding);
    bound = () =>
      request(draftPath, {
        headers: { Cookie: cookie, 'X-NTC-Draft-Session': result.json.binding },
        data: draftCheck,
      });
  }
  const expire = "UPDATE public.users_sessions SET mfa_seen = now() - interval '31 minutes'";
  await pool.query(expire + ' WHERE id = $1', [sid]);
  if (bound) {
    const expired = await bound();
    assert.equal(expired.status, 403);
    assert.ok(!expired.headers['x-ntc-draft-session']);
    assert.ok(!Object.hasOwn(expired.json ?? {}, 'binding'));
    const replay = await bound();
    assert.equal(replay.status, 401);
    assert.ok(!replay.headers['x-ntc-draft-session']);
    console.log('OK: vínculo editorial não recupera sessão expirada; replay recusado.');
  } else {
    assert.equal((await post(access, cookie)).status, 403);
  }
  assert.equal(await sessionRow(payload, sid), undefined);
  assert.equal((await post(access, cookie)).status, 401);
  console.log('OK: revogação das demais sessões e inatividade sem estender validade absoluta.');

  // Reservar 21 chamadas e uma vaga de controle na origem, independentemente
  // da quantidade de provas anteriores. O limite individual deve agir primeiro.
  const accountStart = originLimit - accountLimit - 2;
  const accountWindow = await primeOriginProbe(payload, accountStart);
  const email = 'rate-probe@example.invalid';
  const scope = accountScope(mfaContext.admissionKey, email);
  const query = 'SELECT window_id, hits FROM ntc_security.admission WHERE scope = $1';
  const initial = await pool.query(query, [scope]);
  assert.ok(initial.rowCount === 0 || BigInt(initial.rows[0].window_id) < BigInt(accountWindow));
  const credentials = { email, password: 'synthetic-invalid' };
  const calls = Array.from({ length: accountLimit + 1 }, (_, i) => {
    const data = { ...credentials, email: i % 2 ? email.toUpperCase() : ' ' + email + ' ' };
    return request('/api/users/login', { data });
  });
  const results = await Promise.all(calls);
  assert.equal(results.filter((result) => result.status === 401).length, accountLimit);
  assert.equal(results.filter((result) => result.status === 429).length, 1);
  assert.ok(results.every((result) => !result.headers['set-cookie']));
  const account = await pool.query(query, [scope]);
  assert.equal(account.rowCount, 1);
  assert.equal(account.rows[0].window_id, accountWindow);
  assert.equal(account.rows[0].hits, accountLimit);
  const afterAccount = await pool.query(query, ['loopback']);
  assert.equal(afterAccount.rowCount, 1);
  assert.equal(afterAccount.rows[0].window_id, accountWindow);
  assert.equal(afterAccount.rows[0].hits, accountStart + accountLimit + 1);
  assert.equal(afterAccount.rows[0].hits, originLimit - 1);
  console.log('OK: limite individual atingido sem esgotar o limite global.');

  // Prova independente da origem: preparar o penúltimo contador na fixture.
  const originWindow = await primeOriginProbe(payload, originLimit - 1);
  const origin = await Promise.all([
    post(access, cookie),
    request(access, { headers: { Cookie: cookie, 'X-Forwarded-For': '192.0.2.1' } }),
  ]);
  assert.deepEqual(origin.map((result) => result.status).sort(), [401, 429]);
  assert.ok(origin.every((result) => !result.headers['set-cookie']));
  const bucket = await pool.query(query, ['loopback']);
  assert.equal(bucket.rowCount, 1);
  assert.equal(bucket.rows[0].window_id, originWindow);
  assert.equal(bucket.rows[0].hits, originLimit);
  console.log('OK: admissão por conta e origem persistida, 429 sem emissão de sessão.');
}
