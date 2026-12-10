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
// Caminho legado exclusivamente para fixtures anteriores, sem acesso de runtime.
// context é produzido pelo serviço pré-MFA confiável, nunca pelo corpo HTTP.
// Não cria sessão nem implementa autorização da etapa primária.
export async function verifyMfaChallenge({ connect, getKey }, context, token, code) {
  return verify(
    connect,
    false,
    async (binding, envelope) => {
      const suppliedKey = getKey(binding.keyVersion);
      if (!Buffer.isBuffer(suppliedKey) || suppliedKey.length !== 32) throw unavailable();
      const key = Buffer.from(suppliedKey);
      try {
        return openTotpSecret(envelope, key, binding);
      } finally {
        key.fill(0);
      }
    },
    context,
    token,
    code,
  );
}

// open recebe a identidade opaca e o envelope, nunca devolve material de chave.
// O segredo TOTP retornado é uma cópia exclusiva transferida ao verificador.
export async function verifyMfaChallengeWithProvider({ connect, open }, context, token, code) {
  return verify(connect, true, open, context, token, code);
}

async function verify(connect, keyed, open, context, token, code) {
  validate(context, code);
  const verifier = mfaChallengeVerifier(token);
  const { accountId, factorId, challengeId, securityVersion, purpose } = context;
  const args = [accountId, securityVersion.toString(), factorId, challengeId, purpose, verifier];
  let client;
  let discard = false;
  let secret;
  try {
    client = await connect();
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL synchronous_commit = 'on'");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
    const factor = one(
      await client.query(
        keyed
          ? 'SELECT * FROM ntc_identity.prepare_mfa_verification_keyed($1, $2, $3, $4, $5, $6)'
          : 'SELECT * FROM ntc_identity.prepare_mfa_verification($1, $2, $3, $4, $5, $6)',
        args,
      ),
    );
    if (
      !Number.isInteger(factor?.key_version) ||
      factor.key_version < 1 ||
      factor.key_version > 2147483647 ||
      (keyed && (typeof factor.key_id !== 'string' || !uuid.test(factor.key_id))) ||
      typeof factor.now_ms !== 'string' ||
      !/^[0-9]{1,16}$/.test(factor.now_ms) ||
      !Number.isSafeInteger(Number(factor.now_ms))
    ) {
      throw unavailable();
    }
    const binding = Object.freeze({
      accountId,
      factorId,
      keyVersion: factor.key_version,
      ...(keyed ? { keyId: factor.key_id } : {}),
    });
    secret = await open(binding, {
      nonce: factor.nonce,
      ciphertext: factor.ciphertext,
      authTag: factor.auth_tag,
    });
    if (!Buffer.isBuffer(secret) || secret.length !== 20) throw unavailable();
    const step = matchTotpTimeStep(secret, code, Number(factor.now_ms));
    if (step === null) throw unavailable();
    await client.query('SELECT ntc_identity.consume_mfa_challenge($1, $2, $3, $4, $5, $6, $7)', [
      ...args,
      step.toString(),
    ]);
    // Se COMMIT falhar, resultado é indeterminado: nunca retornar sucesso ou repetir.
    discard = true;
    if ((await client.query('COMMIT'))?.command !== 'COMMIT') throw unavailable();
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
    if (Buffer.isBuffer(secret)) secret.fill(0);
    verifier.fill(0);
    if (client) {
      try {
        await client.release(discard);
      } catch {
        throw unavailable();
      }
    }
  }
}
