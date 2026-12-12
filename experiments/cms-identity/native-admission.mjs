import { createHmac, KeyObject } from 'node:crypto';
import { auditSecurity } from './native-security-events.mjs';

export const originLimit = 300;
export const accountLimit = 20;

export function accountScope(key, email) {
  if (
    !(key instanceof KeyObject) ||
    key.type !== 'secret' ||
    key.symmetricKeySize !== 32 ||
    typeof email !== 'string' ||
    email.length > 254
  ) {
    throw new Error('Escopo de admissão inválido.');
  }
  const normalized = email.trim().toLowerCase();
  const digest = createHmac('sha256', key)
    .update(JSON.stringify(['ntc:admission:v1', normalized]))
    .digest('hex');
  return 'account:' + digest;
}

async function claim(client, scope, windowId, limit) {
  const result = await client.query(
    `INSERT INTO ntc_security.admission AS bucket(scope, window_id, hits) VALUES ($1, $2, 1)
    ON CONFLICT (scope) DO UPDATE SET window_id = EXCLUDED.window_id,
      hits = CASE WHEN bucket.window_id < EXCLUDED.window_id THEN 1 ELSE bucket.hits + 1 END
    WHERE bucket.window_id <= EXCLUDED.window_id
      AND (bucket.window_id < EXCLUDED.window_id OR bucket.hits < $3)
    RETURNING hits`,
    [scope, windowId, limit],
  );
  return result.rows[0]?.hits ?? null;
}

// CI em loopback: uma origem real, não Origin ou X-Forwarded-For fornecidos pelo cliente.
export async function admitNativeHttp(payload, key, email = null) {
  const account = email === null ? null : accountScope(key, email);
  const client = await payload.db.pool.connect();
  let commitStarted = false;
  let discard = false;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const time = await client.query(
      'SELECT floor(extract(epoch FROM clock_timestamp()) / 300)::bigint AS window_id',
    );
    const windowId = time.rows[0].window_id;
    const origin = await claim(client, 'loopback', windowId, originLimit);
    let allowed = origin !== null;
    if (allowed) {
      if (origin === originLimit) await auditSecurity(client, 'limit.origin', 'accepted');
      await client.query(
        "DELETE FROM ntc_security.admission WHERE scope <> 'loopback' AND window_id < $1",
        [windowId],
      );
      if (account) {
        const hits = await claim(client, account, windowId, accountLimit);
        allowed = hits !== null;
        if (hits === accountLimit) await auditSecurity(client, 'limit.account', 'accepted');
      }
    }
    commitStarted = true;
    await client.query('COMMIT');
    return allowed;
  } catch (error) {
    if (commitStarted) {
      discard = true;
      throw new Error('Admissão não confirmada.');
    }
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
      throw new Error('Rollback de admissão não confirmado.');
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
