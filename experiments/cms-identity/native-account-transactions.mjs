import { readProbeEnvironment } from './environment.mjs';
import { auditSecurity } from './native-security-events.mjs';

const roles = new Set(['administrator', 'editor', 'author']);
const states = new Set(['active', 'suspended']);
const validId = (id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;

export class AccountChangeDenied extends Error {
  constructor() {
    super('Alteração de conta recusada.');
    this.name = 'AccountChangeDenied';
  }
}

function isEligible(row) {
  return row?.role === 'administrator' && row.status === 'active' && row._verified === true;
}

// Primitiva de persistência da prova CI. actorId NÃO autentica uma pessoa.
// Não importar em HTTP, Server Actions ou runtime até existir autoridade MFA.
export async function changeNativeAccount(payload, input, audit = false) {
  const { connectionString } = readProbeEnvironment();
  const db = payload.db;
  const users = payload.collections.users?.config;
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
    process.env.VERCEL ||
    !/^ci-[a-f0-9]{32}$/.test(process.env.NTC_CMS_PERSISTENCE_LABEL ?? '') ||
    db.poolOptions?.connectionString !== connectionString ||
    payload.config.admin.disable !== true ||
    payload.config.graphQL.disable !== true ||
    users?.endpoints !== false ||
    !users.auth?.verify ||
    !users.auth?.useSessions
  ) {
    throw new Error('Alteração experimental não autorizada.');
  }

  if (
    !input ||
    Object.keys(input).sort().join(',') !== 'actorId,field,targetId,value' ||
    !validId(input.actorId) ||
    !validId(input.targetId) ||
    !(
      (input.field === 'role' && roles.has(input.value)) ||
      (input.field === 'status' && states.has(input.value))
    )
  ) {
    throw new AccountChangeDenied();
  }
  const { actorId, targetId, field, value } = input;
  const client = await db.pool.connect();
  let commitStarted = false;
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const identity = await client.query(
      "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
    );
    if (identity.rows[0]?.allowed !== true) throw new AccountChangeDenied();

    // O singleton existente serializa TODAS as alterações desta primitiva.
    // Ler papel/estado novamente depois do lock, nunca confiar no JWT antigo.
    const marker = await client.query(
      'SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE',
    );
    if (marker.rows.length !== 1 || marker.rows[0].consumed !== true) {
      throw new AccountChangeDenied();
    }
    const accounts = await client.query(
      'SELECT id, role, status, _verified FROM public.users ' +
        'WHERE id = ANY($1::integer[]) ORDER BY id FOR UPDATE',
      [[actorId, targetId]],
    );
    const actor = accounts.rows.find((row) => row.id === actorId);
    const target = accounts.rows.find((row) => row.id === targetId);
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
        if (remaining.rows[0]?.present !== true) throw new AccountChangeDenied();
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
      if (audit) await auditSecurity(client, 'account.' + field, 'accepted', actorId, targetId);
      result = { changed: true, revokedSessions: revoked.rowCount };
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
