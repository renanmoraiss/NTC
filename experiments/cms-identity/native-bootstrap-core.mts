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

type BootstrapDatabase<Handle extends object, Statement> = {
  sessions: Readonly<Record<string, { db?: Handle } | undefined>>;
  beginTransaction(options: { isolationLevel: 'read committed' }): Promise<TransactionId | null | undefined>;
  execute(options: { db: Handle; sql: Statement }): Promise<SqlResult>;
  commitTransaction(id: TransactionId): Promise<unknown>;
  rollbackTransaction(id: TransactionId): Promise<unknown>;
};
type BootstrapStatements<Statement> = {
  lockTimeout: Statement;
  statementTimeout: Statement;
  marker: Statement;
  existing: Statement;
  consume(administratorID: number): Statement;
};

// Trusted adapter operations, not externally supplied SQL or credentials.
export function createBootstrapPorts<Handle extends object, Statement, Req extends { transactionID?: unknown }>(
  db: BootstrapDatabase<Handle, Statement>,
  statements: BootstrapStatements<Statement>,
  createRequest: (id: TransactionId) => Promise<Req>,
  createUser: (req: Req, input: Input) => Promise<{ id: unknown }>,
  persisted: Ports['persisted'],
): Ports {
  let transaction: Handle | undefined;
  function requireHandle(id: TransactionId): Handle {
    if (!transaction || db.sessions[id]?.db !== transaction)
      throw new Error('Transação obrigatória encerrada.');
    return transaction;
  }
  function execute(id: TransactionId, statement: Statement) {
    return db.execute({ db: requireHandle(id), sql: statement });
  }
  return {
    begin: () => db.beginTransaction({ isolationLevel: 'read committed' }),
    lockTimeout(id) {
      transaction = db.sessions[id]?.db;
      if (!transaction) throw new Error('Transação obrigatória ausente.');
      return execute(id, statements.lockTimeout);
    },
    statementTimeout: (id) => execute(id, statements.statementTimeout),
    marker: (id) => execute(id, statements.marker),
    existing: (id) => execute(id, statements.existing),
    async create(id, input) {
      requireHandle(id);
      const req = await createRequest(id);
      requireHandle(id);
      if (req.transactionID !== id) throw new Error('Transação alterada.');
      const created = await createUser(req, input);
      requireHandle(id);
      return { id: created.id, transactionID: req.transactionID };
    },
    consume: (id, administratorID) => execute(id, statements.consume(administratorID)),
    commit(id) {
      requireHandle(id);
      return db.commitTransaction(id);
    },
    async rollback(id) {
      // Never roll back a replacement connection using the reused identifier.
      // If ownership was lost, the caller still receives the original failure.
      if (transaction && db.sessions[id]?.db !== transaction) return;
      await db.rollbackTransaction(id);
    },
    persisted,
  };
}
