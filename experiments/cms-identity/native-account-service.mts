import { auditSecurity } from './native-security-events.mts';
import { readNativeAccountChange } from './native-identity-inputs.mts';

type AccountSqlResult = { rows: unknown[]; rowCount: number | null };
type AccountSqlValue = string | number | null | number[];
export type AccountSqlClient = {
  query(sql: string, values?: AccountSqlValue[]): Promise<AccountSqlResult>;
  release(discard: boolean): void;
};
export type AccountSqlPool = { connect(): Promise<AccountSqlClient> };
export type AccountChangeResult = { changed: boolean; revokedSessions: number | null };

export class AccountChangeDenied extends Error {
  constructor() {
    super('Alteração de conta recusada.');
    this.name = 'AccountChangeDenied';
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isEligible(row: Record<string, unknown> | undefined): boolean {
  return row?.role === 'administrator' && row.status === 'active' && row._verified === true;
}
function flag(row: unknown, key: string): boolean {
  return record(row) && row[key] === true;
}

// Primitiva interna de persistência. O adaptador verifica a fixture antes de chamar.
// actorId não autentica uma pessoa nem comprova MFA.
export async function changeNativeAccountCore(pool: AccountSqlPool, input: unknown, audit = false): Promise<AccountChangeResult> {
  const change = readNativeAccountChange(input);
  if (!change) throw new AccountChangeDenied();
  const { actorId, targetId, field, value } = change;
  const client = await pool.connect();
  let commitStarted = false;
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const identity = await client.query(
      "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
    );
    if (!flag(identity.rows[0], 'allowed')) throw new AccountChangeDenied();

    // O singleton serializa todas as alterações. Revalidar papel/estado após o lock.
    const marker = await client.query(
      'SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE',
    );
    if (marker.rows.length !== 1 || !flag(marker.rows[0], 'consumed')) throw new AccountChangeDenied();
    const accounts = await client.query(
      'SELECT id, role, status, _verified FROM public.users ' +
        'WHERE id = ANY($1::integer[]) ORDER BY id FOR UPDATE',
      [[actorId, targetId]],
    );
    const rows = accounts.rows.filter(record);
    const actor = rows.find((row) => row.id === actorId);
    const target = rows.find((row) => row.id === targetId);
    if (!isEligible(actor) || !target) throw new AccountChangeDenied();

    let result: AccountChangeResult = { changed: false, revokedSessions: 0 };
    if (target[field] !== value) {
      const next = { ...target, [field]: value };
      if (isEligible(target) && !isEligible(next)) {
        const remaining = await client.query(
          "SELECT EXISTS (SELECT 1 FROM public.users WHERE id <> $1 AND role = 'administrator' " +
            "AND status = 'active' AND _verified IS TRUE) AS present",
          [targetId],
        );
        if (!flag(remaining.rows[0], 'present')) throw new AccountChangeDenied();
      }
      const update =
        field === 'role'
          ? 'UPDATE public.users SET role = $1, updated_at = now() WHERE id = $2'
          : 'UPDATE public.users SET status = $1, updated_at = now() WHERE id = $2';
      const updated = await client.query(update, [value, targetId]);
      if (updated.rowCount !== 1) throw new Error('Alteração não confirmada.');
      const revokeSQL = 'DELETE FROM public.users_sessions WHERE _parent_id = $1';
      const revoked = await client.query(revokeSQL, [targetId]);
      if (audit) await auditSecurity(client, 'account.' + field, 'accepted', actorId, targetId);
      result = { changed: true, revokedSessions: revoked.rowCount };
    }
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
