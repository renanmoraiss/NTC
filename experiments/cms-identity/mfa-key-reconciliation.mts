import { randomBytes, randomUUID } from 'node:crypto';
import { openTotpSecret, sealTotpSecret, type TotpEnvelope } from './totp-envelope.mts';

const unavailable = () => new Error('Reconciliação MFA indisponível.');
const maxVersion = 2147483647;
const maxUses = 1048576;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
type Evidence = Readonly<{ version: number; keyId: string }>;
type Plan = Evidence & Readonly<{ floor: number }>;
type Binding = Readonly<{ accountId: string; factorId: string; keyVersion: number; keyId: string }>;
type Material = { keyId: string; key: Buffer; uses: number };
type Attempt = { token: symbol; candidate: Plan | null };
type QueryResult = { rows?: unknown[]; command?: string };
type Client = { query(sql: string, values?: string[]): Promise<QueryResult>; release(discard: boolean): void | Promise<void> };
type Connect = () => Promise<Client>;
type RecoveryAuthority<Token> = {
  claim(): Token | Promise<Token>;
  stage(token: Token, inventory: unknown[]): unknown | Promise<unknown>;
  activate(token: Token, evidence: Evidence): void | Promise<void>;
};

// Simulador efêmero, independente do snapshot SQL. Não é KMS ou armazenamento durável.
export function createExperimentalRecoveryAuthority() {
  const history = new Map<number, Material>();
  let highWater = 0;
  let active: number | null = null;
  let attempt: Attempt | null = null;

  function requireAttempt(token: unknown): Attempt {
    if (!attempt || attempt.token !== token || active !== null) throw unavailable();
    return attempt;
  }

  function material(binding: Binding): Material {
    const record = history.get(binding?.keyVersion);
    if (!record || record.keyId !== binding.keyId) throw unavailable();
    return record;
  }

  return Object.freeze({
    fence() {
      active = null;
      attempt = null;
    },
    claim(): symbol {
      if (active !== null || attempt !== null) throw unavailable();
      const token = Symbol('recovery');
      attempt = { token, candidate: null };
      return token;
    },
    stage(token: unknown, inventory: unknown): Plan {
      const current = requireAttempt(token);
      if (current.candidate || !Array.isArray(inventory) || highWater >= maxVersion) {
        throw unavailable();
      }
      const seen = new Set<number>();
      let localMax = 0;
      let localActive = 0;
      for (const row of inventory) {
        if (
          !isRow(row) || typeof row.version !== 'number' ||
          !Number.isInteger(row.version) ||
          row.version < 1 ||
          seen.has(row.version) ||
          typeof row.keyId !== 'string' ||
          !uuid.test(row.keyId) ||
          (row.state !== 'active' && row.state !== 'decrypt_only') ||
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
      current.candidate = candidate;
      return candidate;
    },
    activate(token: unknown, evidence: unknown) {
      const candidate = requireAttempt(token).candidate;
      if (!candidate || !isRow(evidence) || evidence.version !== candidate.version) throw unavailable();
      if (evidence.keyId !== candidate.keyId) throw unavailable();
      active = candidate.version;
      attempt = null;
    },
    status() {
      return Object.freeze({ highWater, active, pending: attempt !== null });
    },
    seal(binding: Binding, secret: unknown): TotpEnvelope & Pick<Binding, 'keyId' | 'keyVersion'> {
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
    open(binding: Binding, envelope: unknown): Buffer {
      return openTotpSecret(envelope, material(binding).key, binding);
    },
  });
}

async function transaction<T>(connect: Connect, execute: (client: Client) => Promise<T>): Promise<T> {
  let client: Client | undefined;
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

function one(result: QueryResult): Row {
  if (!Array.isArray(result?.rows) || result.rows.length !== 1 || !isRow(result.rows[0])) throw unavailable();
  return result.rows[0];
}

// O operador já isolou todas as instâncias e acionou fence fora do banco.
// Nenhum retry automático. Uma tentativa incerta exige reconciliação humana.
export async function reconcileMfaKeys<Token>({ authority, connect }: { authority: RecoveryAuthority<Token>; connect: Connect }): Promise<Evidence> {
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
      if (!Array.isArray(inventory?.rows)) throw unavailable();
      return { epoch, inventory: inventory.rows };
    });
    const proposed = await authority.stage(token, snapshot.inventory);
    if (
      !isRow(proposed) || typeof proposed.floor !== 'number' ||
      !Number.isInteger(proposed.floor) ||
      proposed.floor < 0 ||
      proposed.version !== proposed.floor + 1 ||
      proposed.version > maxVersion ||
      typeof proposed.keyId !== 'string' ||
      !uuid.test(proposed.keyId)
    ) {
      throw unavailable();
    }
    const plan: Plan = Object.freeze({ floor: proposed.floor, version: proposed.version, keyId: proposed.keyId });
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
      return Object.freeze({ version: plan.version, keyId: plan.keyId });
    });
    await authority.activate(token, evidence);
    return Object.freeze({ version: plan.version, keyId: plan.keyId });
  } catch {
    throw unavailable();
  }
}
