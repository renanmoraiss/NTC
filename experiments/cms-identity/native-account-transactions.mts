import type { Payload } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { isNativeRole, nativeStates } from './native-access-policy.mts';
import type { NativeAccountState, NativeRole } from './native-access-policy.mts';
import { auditSecurity } from './native-security-events.mts';

type AccountChange = { actorId: number; targetId: number } & (
  { field: 'role'; value: NativeRole } | { field: 'status'; value: NativeAccountState }
);
type AccountRow = {
  id: number;
  role: NativeRole;
  status: NativeAccountState;
  _verified: boolean | null;
};
type AccountChangeResult = { changed: boolean; revokedSessions: number };
type AccountClient = {
  query(
    sql: string,
    values?: (number | number[] | string | null)[],
  ): Promise<{ rows: unknown[]; rowCount: number | null }>;
  release(discard: boolean): void;
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const isNativeState = (value: unknown): value is NativeAccountState =>
  nativeStates.some((state) => state === value);

function isAccountChange(input: unknown): input is AccountChange {
  return (
    isRow(input) &&
    Object.keys(input).sort().join(',') === 'actorId,field,targetId,value' &&
    validId(input.actorId) &&
    validId(input.targetId) &&
    ((input.field === 'role' && isNativeRole(input.value)) ||
      (input.field === 'status' && isNativeState(input.value)))
  );
}

function isAccountRow(row: unknown): row is AccountRow {
  return (
    isRow(row) &&
    validId(row.id) &&
    isNativeRole(row.role) &&
    isNativeState(row.status) &&
    (row._verified === null || typeof row._verified === 'boolean')
  );
}

export class AccountChangeDenied extends Error {
  constructor() {
    super('Alteração de conta recusada.');
    this.name = 'AccountChangeDenied';
  }
}

function isEligible(row: AccountRow | undefined): boolean {
  return row?.role === 'administrator' && row.status === 'active' && row._verified === true;
}

// Primitiva de persistência da prova CI. actorId NÃO autentica uma pessoa.
// Não importar em HTTP, Server Actions ou runtime até existir autoridade MFA.
export async function changeNativeAccount(
  payload: Payload,
  input: unknown,
  audit = false,
): Promise<AccountChangeResult> {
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

  if (!isAccountChange(input)) {
    throw new AccountChangeDenied();
  }
  const { actorId, targetId, field, value } = input;
  const client: AccountClient = await db.pool.connect();
  let commitStarted = false;
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const identity = await client.query(
      "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
    );
    const identityRow = identity.rows[0];
    if (!isRow(identityRow) || identityRow.allowed !== true) throw new AccountChangeDenied();

    // O singleton existente serializa TODAS as alterações desta primitiva.
    // Ler papel/estado novamente depois do lock, nunca confiar no JWT antigo.
    const marker = await client.query(
      'SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE',
    );
    const markerRow = marker.rows[0];
    if (marker.rows.length !== 1 || !isRow(markerRow) || markerRow.consumed !== true) {
      throw new AccountChangeDenied();
    }
    const accounts = await client.query(
      'SELECT id, role, status, _verified FROM public.users ' +
        'WHERE id = ANY($1::integer[]) ORDER BY id FOR UPDATE',
      [[actorId, targetId]],
    );
    const rows = accounts.rows;
    if (!rows.every(isAccountRow)) throw new AccountChangeDenied();
    const actor = rows.find((row) => row.id === actorId);
    const target = rows.find((row) => row.id === targetId);
    if (!isEligible(actor) || !target) throw new AccountChangeDenied();

    let result = { changed: false, revokedSessions: 0 };
    if (target[field] !== value) {
      const next = { ...target, [field]: value };
      if (isEligible(target) && !isEligible(next)) {
        const remaining = await client.query(
          "SELECT EXISTS (SELECT 1 FROM public.users WHERE id <> $1 AND role = 'administrator' " +
            "AND status = 'active' AND _verified IS TRUE) AS present",
          [targetId],
        );
        const remainingRow = remaining.rows[0];
        if (!isRow(remainingRow) || remainingRow.present !== true) throw new AccountChangeDenied();
      }
      // SQL parametrizado e coluna escolhida de duas constantes, não de texto do cliente.
      const update =
        field === 'role'
          ? 'UPDATE public.users SET role = $1, updated_at = now() WHERE id = $2'
          : 'UPDATE public.users SET status = $1, updated_at = now() WHERE id = $2';
      const updated = await client.query(update, [value, targetId]);
      if (updated.rowCount !== 1) throw new Error('Alteração não confirmada.');
      const revokeSQL = 'DELETE FROM public.users_sessions WHERE _parent_id = $1';
      const revoked = await client.query(revokeSQL, [targetId]);
      const revokedSessions = revoked.rowCount;
      if (
        revokedSessions === null ||
        !Number.isSafeInteger(revokedSessions) ||
        revokedSessions < 0
      ) {
        throw new Error('Revogação de sessões não confirmada.');
      }
      if (audit) await auditSecurity(client, `account.${field}`, 'accepted', actorId, targetId);
      result = { changed: true, revokedSessions };
    }
    // Usar o COMMIT do mesmo cliente pg: não suprimir erro do adapter.
    commitStarted = true;
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (commitStarted) {
      // Não repetir automaticamente: resultado do commit pode ser indeterminado.
      discard = true;
      throw new Error('Resultado do commit não confirmado.');
    }
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
      throw new Error('Rollback não confirmado.');
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
