const unavailable = () => new Error('Autoridade MFA indisponível.');
const maxVersion = 2147483647;
const maxUses = 1048576;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
const isVersion = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maxVersion;
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
type QueryResult = { rows?: unknown[]; command?: string };
type Client = { query(sql: string, args?: string[]): Promise<QueryResult>; release(discard: boolean): void | Promise<void> };
type Connect = () => Promise<Client>;
type InventoryEntry = { version: number; keyId: string };

function one(result: QueryResult): Row {
  if (!Array.isArray(result?.rows) || result.rows.length !== 1 || !isRow(result.rows[0])) throw unavailable();
  return result.rows[0];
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
    if ((await client.query('COMMIT'))?.command !== 'COMMIT') throw unavailable();
    discard = false;
    return result;
  } catch {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Descartar conexão após erro, inclusive resultado incerto.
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

function snapshotInventory(inventory: unknown): InventoryEntry[] {
  if (!Array.isArray(inventory)) throw unavailable();
  const seen = new Set<number>();
  let latest = 0;
  let active = 0;
  const snapshot: InventoryEntry[] = [];
  for (const row of inventory) {
    if (!isRow(row)) throw unavailable();
    const { version, keyId, state } = row;
    if (!isVersion(version) || !isUuid(keyId) || seen.has(version)) throw unavailable();
    if (state !== 'active' && state !== 'decrypt_only') throw unavailable();
    seen.add(version);
    latest = Math.max(latest, version);
    if (state === 'active') {
      if (active !== 0) throw unavailable();
      active = version;
    }
    snapshot.push({ version, keyId });
  }
  if (latest !== active) throw unavailable();
  return snapshot;
}

async function inspect(client: Client, token: string, snapshot: InventoryEntry[]): Promise<number> {
  const control = await client.query('SELECT ntc_authority.lock_recovery($1) AS floor', [token]);
  const floor = one(control).floor;
  if (typeof floor !== 'number' || !Number.isInteger(floor) || floor < 0 || floor >= maxVersion) throw unavailable();
  const result = await client.query(
    'SELECT version, key_id AS "keyId" FROM ntc_authority.recovery_inventory($1) ORDER BY version',
    [token],
  );
  if (!Array.isArray(result?.rows) || result.rows.length !== floor) throw unavailable();
  for (let i = 0; i < result.rows.length; i += 1) {
    const row = result.rows[i];
    if (!isRow(row) || row.version !== i + 1 || !isUuid(row.keyId)) throw unavailable();
  }
  for (const row of snapshot) {
    const recorded = result.rows[row.version - 1];
    if (!isRow(recorded) || recorded.keyId !== row.keyId) throw unavailable();
  }
  return floor;
}

// Adaptador experimental de metadados. connect entrega conexão exclusiva;
// provisionKey cria material novo, exclusivo, não habilitado para cifragem.
// Nunca repetir provisionamento ou operações cujo COMMIT ficou incerto.
export function createMfaRecoveryAuthority({ connect, provisionKey }: { connect: Connect; provisionKey(request: Readonly<{ version: number }>): unknown | Promise<unknown> }) {
  const run = <T,>(execute: (client: Client) => Promise<T>) => transaction(connect, execute);
  return Object.freeze({
    async claim() {
      return run(async (client) => {
        const token = one(await client.query('SELECT ntc_authority.claim() AS token')).token;
        if (!isUuid(token)) throw unavailable();
        return token;
      });
    },
    async stage(token: unknown, inventory: unknown) {
      try {
        if (!isUuid(token)) throw unavailable();
        const snapshot = snapshotInventory(inventory);
        const floor = await run((client) => inspect(client, token, snapshot));
        const keyId = await provisionKey(Object.freeze({ version: floor + 1 }));
        if (!isUuid(keyId)) throw unavailable();
        return await run(async (client) => {
          if ((await inspect(client, token, snapshot)) !== floor) throw unavailable();
          const result = await client.query('SELECT ntc_authority.stage($1, $2) AS version', [
            token,
            keyId,
          ]);
          const version = one(result).version;
          if (version !== floor + 1) throw unavailable();
          return Object.freeze({ floor, version, keyId });
        });
      } catch {
        throw unavailable();
      }
    },
    async activate(token: unknown, evidence: unknown) {
      if (!isRow(evidence)) throw unavailable();
      const { version, keyId } = evidence;
      if (!isUuid(token) || !isVersion(version) || !isUuid(keyId)) throw unavailable();
      await run(async (client) => {
        const result = await client.query('SELECT ntc_authority.activate($1, $2, $3)', [
          token,
          String(version),
          keyId,
        ]);
        one(result);
      });
    },
  });
}

export function createMfaFenceAuthority({ connect }: { connect: Connect }) {
  return Object.freeze({
    async fence() {
      await transaction(connect, async (client) => {
        one(await client.query('SELECT ntc_authority.fence()'));
      });
    },
  });
}

export function createMfaUsageAuthority({ connect }: { connect: Connect }) {
  const run = <T,>(execute: (client: Client) => Promise<T>) => transaction(connect, execute);
  return Object.freeze({
    async reserveUse(binding: unknown) {
      if (!isRow(binding)) throw unavailable();
      const { keyVersion, keyId } = binding;
      if (!isVersion(keyVersion) || !isUuid(keyId)) throw unavailable();
      return run(async (client) => {
        const result = await client.query(
          'SELECT ntc_authority.reserve_use($1, $2)::text AS ordinal',
          [String(keyVersion), keyId],
        );
        const ordinal = one(result).ordinal;
        if (
          typeof ordinal !== 'string' ||
          !/^[1-9][0-9]{0,6}$/.test(ordinal) ||
          Number(ordinal) > maxUses
        ) {
          throw unavailable();
        }
        return ordinal;
      });
    },
  });
}
