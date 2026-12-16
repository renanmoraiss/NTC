import { randomBytes, randomUUID } from 'node:crypto';
import { openTotpSecret, sealTotpSecret } from './totp-envelope.mts';

const unavailable = () => new Error('Reconciliação MFA indisponível.');
const maxVersion = 2147483647;
const maxUses = 1048576;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Simulador efêmero, independente do snapshot SQL. Não é KMS ou armazenamento durável.
export function createExperimentalRecoveryAuthority() {
  const history = new Map();
  let highWater = 0;
  let active = null;
  let attempt = null;

  function requireAttempt(token) {
    if (!attempt || attempt.token !== token || active !== null) throw unavailable();
  }

  function material(binding) {
    const record = history.get(binding?.keyVersion);
    if (!record || record.keyId !== binding.keyId) throw unavailable();
    return record;
  }

  return Object.freeze({
    fence() {
      active = null;
      attempt = null;
    },
    claim() {
      if (active !== null || attempt !== null) throw unavailable();
      const token = Symbol('recovery');
      attempt = { token, candidate: null };
      return token;
    },
    stage(token, inventory) {
      requireAttempt(token);
      if (attempt.candidate || !Array.isArray(inventory) || highWater >= maxVersion) {
        throw unavailable();
      }
      const seen = new Set();
      let localMax = 0;
      let localActive = 0;
      for (const row of inventory) {
        if (
          !row ||
          !Number.isInteger(row.version) ||
          row.version < 1 ||
          seen.has(row.version) ||
          typeof row.keyId !== 'string' ||
          !uuid.test(row.keyId) ||
          !['active', 'decrypt_only'].includes(row.state) ||
          history.get(row.version)?.keyId !== row.keyId
        ) {
          throw unavailable();
        }
        seen.add(row.version);
        localMax = Math.max(localMax, row.version);
        if (row.state === 'active') {
          if (localActive !== 0) throw unavailable();
          localActive = row.version;
        }
      }
      if (localMax !== localActive) throw unavailable();
      const keyId = randomUUID();
      if ([...history.values()].some((record) => record.keyId === keyId)) throw unavailable();
      const floor = highWater;
      const version = floor + 1;
      const key = randomBytes(32);
      history.set(version, { keyId, key, uses: 0 });
      highWater = version;
      const candidate = Object.freeze({ floor, version, keyId });
      attempt.candidate = candidate;
      return candidate;
    },
    activate(token, evidence) {
      requireAttempt(token);
      const candidate = attempt.candidate;
      if (!candidate || evidence?.version !== candidate.version) throw unavailable();
      if (evidence.keyId !== candidate.keyId) throw unavailable();
      active = candidate.version;
      attempt = null;
    },
    status() {
      return Object.freeze({ highWater, active, pending: attempt !== null });
    },
    seal(binding, secret) {
      const record = material(binding);
      if (active !== binding.keyVersion || record.uses >= maxUses) throw unavailable();
      // Contador independente; a falha de cifragem não recupera orçamento.
      record.uses += 1;
      return {
        ...sealTotpSecret(secret, record.key, binding),
        keyId: binding.keyId,
        keyVersion: binding.keyVersion,
      };
    },
    open(binding, envelope) {
      return openTotpSecret(envelope, material(binding).key, binding);
    },
  });
}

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
    const result = await execute(client);
    const committed = await client.query('COMMIT');
    if (committed?.command !== 'COMMIT') throw unavailable();
    discard = false;
    return result;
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

function one(result) {
  if (result?.rows?.length !== 1 || !result.rows[0]) throw unavailable();
  return result.rows[0];
}

// O operador já isolou todas as instâncias e acionou fence fora do banco.
// Nenhum retry automático. Uma tentativa incerta exige reconciliação humana.
export async function reconcileMfaKeys({ authority, connect }) {
  try {
    const token = await authority.claim();
    const snapshot = await transaction(connect, async (client) => {
      const result = await client.query(
        'SELECT ntc_identity.begin_mfa_key_recovery()::text AS epoch',
      );
      const epoch = one(result).epoch;
      if (typeof epoch !== 'string' || !/^[1-9][0-9]{0,18}$/.test(epoch)) throw unavailable();
      if (BigInt(epoch) > 9223372036854775807n) throw unavailable();
      const inventory = await client.query(
        'SELECT version, key_id AS "keyId", state FROM ntc_identity.mfa_key_versions ORDER BY version',
      );
      return { epoch, inventory: inventory.rows };
    });
    const plan = await authority.stage(token, snapshot.inventory);
    if (
      !Number.isInteger(plan.floor) ||
      plan.floor < 0 ||
      plan.version !== plan.floor + 1 ||
      plan.version > maxVersion ||
      typeof plan.keyId !== 'string' ||
      !uuid.test(plan.keyId)
    ) {
      throw unavailable();
    }
    await transaction(connect, async (client) => {
      const result = await client.query(
        'SELECT ntc_identity.complete_mfa_key_recovery($1, $2, $3) AS version',
        [snapshot.epoch, String(plan.floor), plan.keyId],
      );
      if (one(result).version !== plan.version) throw unavailable();
    });
    const evidence = await transaction(connect, async (client) => {
      const result = await client.query(
        'SELECT k.version, k.key_id AS "keyId" FROM ntc_identity.mfa_key_control c JOIN ntc_identity.mfa_key_recoveries r ON r.epoch = c.recovery_epoch JOIN ntc_identity.mfa_key_versions k ON k.version = r.new_version WHERE c.singleton AND NOT c.recovery_blocked AND c.recovery_epoch = $1 AND c.last_recovery_floor = $2 AND r.completed_at IS NOT NULL AND r.external_floor = $2 AND k.state = \'active\' AND k.reserved_uses = 0 AND k.version = $3 AND k.key_id = $4',
        [snapshot.epoch, String(plan.floor), String(plan.version), plan.keyId],
      );
      const row = one(result);
      if (row.version !== plan.version || row.keyId !== plan.keyId) throw unavailable();
      return row;
    });
    await authority.activate(token, evidence);
    return Object.freeze({ version: plan.version, keyId: plan.keyId });
  } catch {
    throw unavailable();
  }
}
