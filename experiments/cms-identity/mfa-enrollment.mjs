import { randomUUID } from 'node:crypto';
import { sealTotpSecret } from './totp-envelope.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const unavailable = () => new Error('Inscrição MFA indisponível.');
const isUuid = (value) => typeof value === 'string' && uuid.test(value);
const validBuffer = (value, size) => Buffer.isBuffer(value) && value.length === size;

function one(result) {
  if (result?.rows?.length !== 1 || !result.rows[0]) throw unavailable();
  return result.rows[0];
}

// Conexão exclusiva, sem transação anterior. O adaptador deve usar a resposta
// real do protocolo e descartar a conexão quando release(true) for chamado.
async function transaction(connect, execute) {
  let client;
  let discard = true;
  try {
    client = await connect();
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL synchronous_commit = 'on'");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
    const value = await execute(client);
    const result = await client.query('COMMIT');
    if (result?.command !== 'COMMIT') throw unavailable();
    discard = false;
    return value;
  } catch {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // A conexão permanece marcada para descarte.
      }
    }
    throw unavailable();
  } finally {
    if (client) {
      try {
        await client.release(discard);
      } catch {
        throw unavailable();
      }
    }
  }
}

// Adaptador experimental local. resolveKey transfere uma cópia exclusiva de
// material, vinculada a um identificador imutável. Não é KMS nem key store.
export function createLocalMfaSealer(resolveKey) {
  return async (binding, secret) => {
    let key;
    try {
      const material = await resolveKey(binding.keyId, binding.keyVersion);
      key = material?.key;
      if (
        material?.keyId !== binding.keyId ||
        material.keyVersion !== binding.keyVersion ||
        !validBuffer(key, 32)
      ) {
        throw unavailable();
      }
      return {
        ...sealTotpSecret(secret, key, binding),
        keyId: binding.keyId,
        keyVersion: binding.keyVersion,
      };
    } catch {
      throw unavailable();
    } finally {
      if (Buffer.isBuffer(key)) key.fill(0);
    }
  };
}

// Contexto vem do serviço autorizado, nunca diretamente de HTTP.
// O provedor confiável deve cifrar uma vez, sem retries, e não reter o segredo.
export async function enrollMfa({ connect, seal }, context, secret) {
  if (
    !isUuid(context?.accountId) ||
    !isUuid(context?.factorId) ||
    typeof context.securityVersion !== 'bigint' ||
    context.securityVersion < 1n ||
    context.securityVersion > 9223372036854775807n ||
    !validBuffer(secret, 20)
  ) {
    throw unavailable();
  }
  const { accountId, factorId, securityVersion } = context;
  const args = [randomUUID(), accountId, securityVersion.toString(), factorId];
  const copy = Buffer.from(secret);
  try {
    const binding = await transaction(connect, async (client) => {
      const result = await client.query(
        'SELECT * FROM ntc_identity.reserve_mfa_enrollment($1, $2, $3, $4)',
        args,
      );
      const row = one(result);
      if (
        !Number.isInteger(row.key_version) ||
        row.key_version < 1 ||
        row.key_version > 2147483647 ||
        !isUuid(row.key_id) ||
        typeof row.ordinal !== 'string' ||
        !/^[1-9][0-9]{0,6}$/.test(row.ordinal) ||
        Number(row.ordinal) > 1048576
      ) {
        throw unavailable();
      }
      return Object.freeze({ accountId, factorId, keyVersion: row.key_version, keyId: row.key_id });
    });
    const envelope = await seal(binding, copy);
    copy.fill(0);
    if (
      envelope?.keyId !== binding.keyId ||
      envelope.keyVersion !== binding.keyVersion ||
      !validBuffer(envelope.nonce, 12) ||
      !validBuffer(envelope.ciphertext, 20) ||
      !validBuffer(envelope.authTag, 16)
    ) {
      throw unavailable();
    }
    const publication = [
      ...args,
      String(binding.keyVersion),
      binding.keyId,
      Buffer.from(envelope.nonce),
      Buffer.from(envelope.ciphertext),
      Buffer.from(envelope.authTag),
    ];
    return await transaction(connect, async (client) => {
      const result = await client.query(
        'SELECT ntc_identity.publish_mfa_enrollment($1, $2, $3, $4, $5, $6, $7, $8, $9) AS id',
        publication,
      );
      if (one(result).id !== factorId) throw unavailable();
      return factorId;
    });
  } catch {
    throw unavailable();
  } finally {
    copy.fill(0);
  }
}
