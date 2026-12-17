type Input = { email: string; password: string };
type TransactionId = number | string;
type SqlResult = { rows: unknown[]; rowCount: number | null };
type Config = {
  connectionString?: unknown;
  adminDisabled?: unknown;
  graphQLDisabled?: unknown;
  endpoints?: unknown;
  verify?: unknown;
  useSessions?: unknown;
};
type Ports = {
  begin(): Promise<TransactionId | null | undefined>;
  lockTimeout(id: TransactionId): Promise<unknown>;
  statementTimeout(id: TransactionId): Promise<unknown>;
  marker(id: TransactionId): Promise<SqlResult>;
  existing(id: TransactionId): Promise<SqlResult>;
  create(id: TransactionId, input: Input): Promise<{ id: unknown; transactionID: unknown }>;
  consume(id: TransactionId, administratorID: number): Promise<SqlResult>;
  commit(id: TransactionId): Promise<unknown>;
  rollback(id: TransactionId): Promise<unknown>;
  persisted(administratorID: number, email: string): Promise<SqlResult>;
};

export class BootstrapClosed extends Error {
  constructor() {
    super('Bootstrap indisponível.');
    this.name = 'BootstrapClosed';
  }
}

function flag(value: unknown, key: string, expected: boolean): boolean {
  return typeof value === 'object' && value !== null && Reflect.get(value, key) === expected;
}

export function readBootstrapInput(input: unknown): Input {
  if (
    typeof input !== 'object' ||
    input === null ||
    Object.keys(input).sort().join(',') !== 'email,password' ||
    !('email' in input) ||
    typeof input.email !== 'string' ||
    !/^[a-z0-9][a-z0-9._+-]{0,63}@example[.]invalid$/.test(input.email) ||
    !('password' in input) ||
    typeof input.password !== 'string' ||
    !/^[a-f0-9]{64}$/.test(input.password)
  ) {
    throw new Error('Credencial sintética inválida.');
  }
  return { email: input.email, password: input.password };
}

// Internal fixture only; the adapter supplies the actual environment and configuration.
export function requireBootstrapConfig(config: Config, connectionString: string): void {
  if (
    config.connectionString !== connectionString ||
    config.adminDisabled !== true ||
    config.graphQLDisabled !== true ||
    config.endpoints !== false ||
    !config.verify ||
    !config.useSessions
  ) {
    throw new Error('Fronteira nativa não está fechada.');
  }
}

// Ports are trusted internal operations using the same transaction handle.
export async function runBootstrapCore(input: Input, ports: Ports): Promise<{ id: number }> {
  const transactionID = await ports.begin();
  if (!transactionID) throw new Error('Transação obrigatória indisponível.');
  let administratorID: number;
  try {
    await ports.lockTimeout(transactionID);
    await ports.statementTimeout(transactionID);
    const marker = await ports.marker(transactionID);
    if (marker.rows.length !== 1 || !flag(marker.rows[0], 'consumed', false)) {
      throw new BootstrapClosed();
    }
    const existing = await ports.existing(transactionID);
    if (!flag(existing.rows[0], 'present', false)) throw new BootstrapClosed();
    const created = await ports.create(transactionID, input);
    if (typeof created.id !== 'number' || !Number.isSafeInteger(created.id) || created.id <= 0) {
      throw new Error('Identificador inesperado.');
    }
    administratorID = created.id;
    if (created.transactionID !== transactionID) throw new Error('Transação alterada.');
    const marked = await ports.consume(transactionID, administratorID);
    if (marked.rowCount !== 1) throw new Error('Consumo de bootstrap não confirmado.');
    await ports.commit(transactionID);
  } catch (error) {
    await ports.rollback(transactionID);
    throw error;
  }
  // Independent read after commit; never automatically retry a write.
  const persisted = await ports.persisted(administratorID, input.email);
  if (persisted.rows.length !== 1) throw new Error('Commit do bootstrap não confirmado.');
  return { id: administratorID };
}
