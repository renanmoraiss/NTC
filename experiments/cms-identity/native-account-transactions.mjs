import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mjs';
import { changeNativeAccountCore } from './native-account-service.mts';
export { AccountChangeDenied } from './native-account-service.mts';

// Primitiva de persistência da prova CI. actorId NÃO autentica uma pessoa.
// Não importar em HTTP, Server Actions ou runtime até existir autoridade MFA.
export async function changeNativeAccount(payload, input, audit = false) {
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
