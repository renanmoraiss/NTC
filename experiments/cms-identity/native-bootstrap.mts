import { sql } from '@payloadcms/db-postgres';
import type { PostgresAdapter } from '@payloadcms/db-postgres';
import { createLocalReq } from 'payload';
import type { Payload } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';

type PostgresTransaction = PostgresAdapter['sessions'][string]['db'];

function hasTransactionExecutor(value: unknown): value is PostgresTransaction {
  return (
    value !== null &&
    typeof value === 'object' &&
    'execute' in value &&
    typeof value.execute === 'function'
  );
}

// Fronteira interna experimental, sem rota ou chamada a partir de dados HTTP.
export class BootstrapClosed extends Error {
  constructor() {
    super('Bootstrap indisponível.');
    this.name = 'BootstrapClosed';
  }
}

export async function bootstrapNativeAdministrator(
  payload: Payload,
  input: unknown,
): Promise<{ id: number }> {
  const { connectionString } = readProbeEnvironment();
  if (!isPersistenceFixtureAllowed()) {
    throw new Error('Bootstrap experimental não autorizado.');
  }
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
  const { email, password } = input;
  const db = payload.db;
  const users = payload.collections.users?.config;
  if (
    db.poolOptions?.connectionString !== connectionString ||
    payload.config.admin.disable !== true ||
    payload.config.graphQL.disable !== true ||
    users?.endpoints !== false ||
    !users.auth?.verify ||
    !users.auth?.useSessions
  ) {
    throw new Error('Fronteira nativa não está fechada.');
  }

  const transactionID = await db.beginTransaction({ isolationLevel: 'read committed' });
  if (!transactionID) throw new Error('Transação obrigatória indisponível.');
  let administratorID: number;
  try {
    const transaction = db.sessions?.[transactionID]?.db;
    if (!hasTransactionExecutor(transaction)) throw new Error('Transação obrigatória ausente.');
    const execute = async (statement: ReturnType<typeof sql>) => {
      if (db.sessions?.[transactionID]?.db !== transaction) {
        throw new Error('Transação obrigatória encerrada.');
      }
      const result = await db.execute({ db: transaction, sql: statement });
      if (!('rowCount' in result)) throw new Error('Resultado PostgreSQL incompatível.');
      return result;
    };
    await execute(sql`SET LOCAL lock_timeout = '5s'`);
    await execute(sql`SET LOCAL statement_timeout = '10s'`);
    const marker = await execute(sql`
      SELECT consumed FROM public.ntc_identity_bootstrap
      WHERE singleton = 1 FOR UPDATE
    `);
    if (marker.rows.length !== 1 || marker.rows[0]?.consumed !== false) {
      throw new BootstrapClosed();
    }
    const existing = await execute(sql`SELECT EXISTS (SELECT 1 FROM public.users) AS present`);
    if (existing.rows[0]?.present !== false) throw new BootstrapClosed();

    const req = await createLocalReq({ req: { transactionID } }, payload);
    const created = await payload.create({
      collection: 'users',
      data: {
        email,
        password,
        role: 'administrator',
        status: 'active',
      },
      overrideAccess: true,
      disableVerificationEmail: true,
      req,
    });
    const id = created.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      throw new Error('Identificador inesperado.');
    }
    administratorID = id;
    if (req.transactionID !== transactionID) throw new Error('Transação alterada.');
    const marked = await execute(sql`
      UPDATE public.ntc_identity_bootstrap
      SET consumed = true, administrator_id = ${administratorID}
      WHERE singleton = 1 AND consumed = false
    `);
    if (marked.rowCount !== 1) throw new Error('Consumo de bootstrap não confirmado.');
    await db.commitTransaction(transactionID);
  } catch (error) {
    await db.rollbackTransaction(transactionID);
    throw error;
  }

  // O adapter fixado pode suprimir falha de commit. Conferir em outra conexão,
  // sem tentar novamente automaticamente nem retornar credenciais ou sessão.
  const persisted = await db.pool.query(
    'SELECT b.administrator_id FROM public.ntc_identity_bootstrap b ' +
      'JOIN public.users u ON u.id = b.administrator_id ' +
      'WHERE b.singleton = 1 AND b.consumed AND u.id = $1 AND u.email = $2 ' +
      "AND u.role = 'administrator' AND u.status = 'active' AND u._verified IS FALSE",
    [administratorID, email],
  );
  if (persisted.rows.length !== 1) throw new Error('Commit do bootstrap não confirmado.');
  return { id: administratorID };
}
