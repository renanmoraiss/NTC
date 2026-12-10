import { createHash, randomBytes } from 'node:crypto';
import { openTotpSecret } from './totp-envelope.mjs';
import { matchTotpTimeStep } from './totp.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const unavailable = () => new Error('Verificação MFA indisponível.');

export function mfaChallengeVerifier(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw unavailable();
  return createHash('sha256')
    .update('ntc:mfa:challenge:v1:', 'ascii')
    .update(Buffer.from(token, 'hex'))
    .digest();
}

export function createMfaChallengeToken() {
  const token = randomBytes(32).toString('hex');
  return { token, verifier: mfaChallengeVerifier(token) };
}

function validate(context, code) {
  if (
    !context ||
    !['accountId', 'factorId', 'challengeId'].every(
      (field) => typeof context[field] === 'string' && uuid.test(context[field]),
    ) ||
    typeof context.securityVersion !== 'bigint' ||
    context.securityVersion < 1n ||
    context.securityVersion > 9223372036854775807n ||
    !['enrollment', 'authentication'].includes(context.purpose) ||
    typeof code !== 'string' ||
    !/^[0-9]{6}$/.test(code)
  ) {
    throw unavailable();
  }
}

function one(result) {
  if (result?.rows?.length !== 1) throw unavailable();
  return result.rows[0];
}

// Experimental. connect entrega conexão exclusiva; release(true) a descarta.
// getKey é síncrono, local, confiável e retorna chave de 32 bytes por versão.
// context é produzido pelo serviço pré-MFA confiável, nunca pelo corpo HTTP.
// Não cria sessão nem implementa autorização da etapa primária.
export async function verifyMfaChallenge({ connect, getKey }, context, token, code) {
  validate(context, code);
  const verifier = mfaChallengeVerifier(token);
  const { accountId, factorId, challengeId, securityVersion, purpose } = context;
  const args = [accountId, securityVersion.toString(), factorId, challengeId, purpose, verifier];
  let client;
  let discard = false;
  let secret;
  let key;
  try {
    client = await connect();
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
    await client.query('SELECT ntc_identity.require_totp_account($1, $2)', args.slice(0, 2));
    const factor = one(
      await client.query(
        'SELECT key_version, nonce, ciphertext, auth_tag FROM ntc_identity.totp_factors WHERE account_id = $1 AND id = $2 FOR UPDATE',
        [accountId, factorId],
      ),
    );
    one(
      await client.query(
        'SELECT id FROM ntc_identity.mfa_challenges WHERE account_id = $1 AND security_version = $2 AND factor_id = $3 AND id = $4 AND purpose = $5 AND verifier = $6 AND consumed_at IS NULL FOR UPDATE',
        args,
      ),
    );
    const clock = one(
      await client.query(
        'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::text AS now_ms',
      ),
    );
    const suppliedKey = getKey(factor.key_version);
    if (!Buffer.isBuffer(suppliedKey) || suppliedKey.length !== 32) throw unavailable();
    key = Buffer.from(suppliedKey);
    secret = openTotpSecret(
      { nonce: factor.nonce, ciphertext: factor.ciphertext, authTag: factor.auth_tag },
      key,
      { accountId, factorId, keyVersion: factor.key_version },
    );
    const step = matchTotpTimeStep(secret, code, Number(clock.now_ms));
    if (step === null) throw unavailable();
    await client.query('SELECT ntc_identity.consume_mfa_challenge($1, $2, $3, $4, $5, $6, $7)', [
      ...args,
      step.toString(),
    ]);
    // Se COMMIT falhar, resultado é indeterminado: nunca retornar sucesso ou repetir.
    discard = true;
    await client.query('COMMIT');
    discard = false;
    return true;
  } catch {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
    }
    throw unavailable();
  } finally {
    secret?.fill(0);
    key?.fill(0);
    verifier.fill(0);
    if (client) client.release(discard);
  }
}
