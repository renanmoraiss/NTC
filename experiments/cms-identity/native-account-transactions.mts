import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { changeNativeAccountCore, type AccountSqlPool, type AccountChangeResult } from './native-account-service.mts';
export { AccountChangeDenied } from './native-account-service.mts';

// Contrato estrutural mínimo do adaptador; não substitui a prova real do Payload.
export type AccountFixturePayload = {
  db: { pool: AccountSqlPool; poolOptions?: { connectionString?: string } };
  config: { admin: { disable?: boolean }; graphQL: { disable?: boolean } };
  collections: { users?: { config: { endpoints?: unknown; auth?: { verify?: unknown; useSessions?: unknown } } } };
};

// Primitiva de persistência da prova CI. actorId NÃO autentica uma pessoa.
// Não importar em HTTP, Server Actions ou runtime até existir autoridade MFA.
export async function changeNativeAccount(payload: AccountFixturePayload, input: unknown, audit = false): Promise<AccountChangeResult> {
  const { connectionString } = readProbeEnvironment();
  const db = payload.db;
  const users = payload.collections.users?.config;
  if (
    !isPersistenceFixtureAllowed() ||
    db.poolOptions?.connectionString !== connectionString ||
    payload.config.admin.disable !== true ||
    payload.config.graphQL.disable !== true ||
    users?.endpoints !== false ||
    !users.auth?.verify ||
    !users.auth?.useSessions
  ) {
    throw new Error('Alteração experimental não autorizada.');
  }

  return changeNativeAccountCore(db.pool, input, audit);
}
