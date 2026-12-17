type TransactionId = string | number;
type QueryResult = { rows: readonly unknown[]; rowCount: number | null };
type Database<Handle, Statement> = {
  sessions: Readonly<Record<string, { db?: Handle } | undefined>>;
  beginTransaction(options: { isolationLevel: 'read committed' }): Promise<TransactionId | null | undefined>;
  execute(options: { db: Handle; sql: Statement }): Promise<QueryResult>;
  commitTransaction(id: TransactionId): Promise<unknown>;
  rollbackTransaction(id: TransactionId): Promise<unknown>;
};
type Statements<Statement> = {
  lockTimeout: Statement;
  statementTimeout: Statement;
  bootstrapLock: Statement;
};
type Transaction<Statement> = {
  id: TransactionId;
  execute(statement: Statement): Promise<QueryResult>;
  guard<T>(operation: () => Promise<T>): Promise<T>;
};

// Internal adapter contract: SQL and denial factory come from trusted server code.
export async function runPayloadSessionTransaction<Handle, Statement, T>(
  db: Database<Handle, Statement>,
  statements: Statements<Statement>,
  denied: () => Error,
  work: (transaction: Transaction<Statement>) => Promise<T>,
): Promise<T> {
  const id = await db.beginTransaction({ isolationLevel: 'read committed' });
  if (!id) throw new Error('Transação de sessão indisponível.');
  const tx = db.sessions[id]?.db;
  if (!tx) throw new Error('Transação de sessão ausente.');
  try {
    const requireHandle = (): Handle => {
      if (db.sessions[id]?.db !== tx) throw new Error('Transação de sessão encerrada.');
      return tx;
    };
    async function guard<R>(operation: () => Promise<R>): Promise<R> {
      requireHandle();
      const result = await operation();
      requireHandle();
      return result;
    }
    const execute = (statement: Statement) =>
      guard(() => db.execute({ db: requireHandle(), sql: statement }));
    await execute(statements.lockTimeout);
    await execute(statements.statementTimeout);
    const marker = await execute(statements.bootstrapLock);
    const row = marker.rows[0];
    if (
      marker.rows.length !== 1 ||
      typeof row !== 'object' ||
      row === null ||
      !('consumed' in row) ||
      row.consumed !== true
    ) {
      throw denied();
    }
    const result = await work({ id, execute, guard });
    if (db.sessions[id]?.db !== tx) throw new Error('Transação de sessão alterada.');
    await db.commitTransaction(id);
    return result;
  } catch (error) {
    // Never roll back a missing or replacement handle by a reused identifier.
    if (db.sessions[id]?.db === tx) await db.rollbackTransaction(id);
    throw error;
  }
}
