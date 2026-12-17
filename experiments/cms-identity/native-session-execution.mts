// Primitivas internas: a verificação da fixture e a autenticação pertencem ao chamador.
export type SessionSqlResult = { rows: unknown[]; rowCount: number | null; command?: string };
export type SessionSqlClient = {
  query(sql: string, values?: (string | number | boolean | null)[]): Promise<SessionSqlResult>;
  release(discard: boolean): void;
};
export type SessionSqlPool = { connect(): Promise<SessionSqlClient> };

// Uma fila por instância, sem bloquear instâncias independentes.
export function createNativeSessionQueue() {
  const queues = new WeakMap<object, Promise<unknown>>();
  return async function serial<T>(instance: object, work: () => Promise<T>): Promise<T> {
    const previous = queues.get(instance) ?? Promise.resolve();
    const current = previous.then(work);
    const tail = current.catch(() => {});
    queues.set(instance, tail);
    try {
      return await current;
    } finally {
      if (queues.get(instance) === tail) queues.delete(instance);
    }
  };
}

// O callback é interno e executa a autenticação e os locks no cliente recebido.
// Não repetir automaticamente um commit de resultado incerto.
export async function runNativeSessionTransaction<T>(
  pool: SessionSqlPool,
  work: (client: SessionSqlClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let commitStarted = false;
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const result = await work(client);
    commitStarted = true;
    if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('Commit não confirmado.');
    return result;
  } catch (error) {
    if (commitStarted) {
      discard = true;
      throw new Error('Resultado do commit de fator não confirmado.');
    }
    try {
      if ((await client.query('ROLLBACK')).command !== 'ROLLBACK') throw new Error('Rollback não confirmado.');
    } catch {
      discard = true;
      throw new Error('Rollback de fator não confirmado.');
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
