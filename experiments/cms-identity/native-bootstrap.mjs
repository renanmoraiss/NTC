import { sql } from '@payloadcms/db-postgres';
import { createLocalReq } from 'payload';
import { readProbeEnvironment } from './environment.mjs';

// Fronteira interna experimental, sem rota ou chamada a partir de dados HTTP.
export class BootstrapClosed extends Error {
  constructor() {
    super('Bootstrap indisponível.');
    this.name = 'BootstrapClosed';
  }
}

export async function bootstrapNativeAdministrator(payload, input) {
  const { connectionString } = readProbeEnvironment();
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
    process.env.VERCEL
  ) {
    throw new Error('Bootstrap experimental não autorizado.');
  }
  if (
    !input ||
    Object.keys(input).sort().join(',') !== 'email,password' ||
    typeof input.email !== 'string' ||
    !/^[a-z0-9][a-z0-9._+-]{0,63}@example[.]invalid$/.test(input.email) ||
    typeof input.password !== 'string' ||
    !/^[a-f0-9]{64}$/.test(input.password)
  ) {
    throw new Error('Credencial sintética inválida.');
  }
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
  let administratorID;
  try {
    const transaction = db.sessions[transactionID]?.db;
    if (!transaction) throw new Error('Transação obrigatória ausente.');
    const execute = (statement) => {
      if (db.sessions[transactionID]?.db !== transaction) {
        throw new Error('Transação obrigatória encerrada.');
      }
      return db.execute({ db: transaction, sql: statement });
    };
    await execute(sql`SET LOCAL lock_timeout = '5s'`);
    await execute(sql`SET LOCAL statement_timeout = '10s'`);
    const marker = await execute(sql`
      SELECT consumed FROM public.ntc_identity_bootstrap
      WHERE singleton = 1 FOR UPDATE
    `);
    if (marker.rows.length !== 1 || marker.rows[0].consumed !== false) {
      throw new BootstrapClosed();
    }
    const existing = await execute(sql`SELECT EXISTS (SELECT 1 FROM public.users) AS present`);
    if (existing.rows[0]?.present !== false) throw new BootstrapClosed();

    const req = await createLocalReq({ req: { transactionID } }, payload);
    const created = await payload.create({
      collection: 'users',
      data: {
        email: input.email,
        password: input.password,
        role: 'administrator',
        status: 'active',
      },
      overrideAccess: true,
      disableVerificationEmail: true,
      req,
    });
    administratorID = created.id;
    if (!Number.isSafeInteger(administratorID) || administratorID <= 0) {
      throw new Error('Identificador inesperado.');
    }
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
    [administratorID, input.email],
  );
  if (persisted.rows.length !== 1) throw new Error('Commit do bootstrap não confirmado.');
  return { id: administratorID };
}
