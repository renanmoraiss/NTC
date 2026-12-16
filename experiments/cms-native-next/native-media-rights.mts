import { permitsNativeAction, type NativeMfaActor } from './native-access-policy.mts';
import { auditSecurity } from './native-security-events.mts';

type Decision = 'authorize' | 'revoke';
type Rights = 'authorized' | 'restricted';
export type MediaRightsInput = { command: 'get'; id: number } | {
  command: 'decide'; id: number; confirmed: true; decision: Decision; round: number; sha256: string;
};
export type MediaRightsClient = {
  query(sql: string, values: (string | number | null)[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
};
type MediaRow = { id: number; owner_id: number; title: string | null; alt: string | null; sha256: string; rights: Rights; _status: 'draft' | 'published' };
type HistoryRow = { round: number; decision: Decision; sha256: string };
type Failure = { status: 400 | 403 | 404 | 409; body: { error: 'invalid_request' | 'forbidden' | 'not_found' | 'conflict' } };
type Projection = { id: number; title: string | null; alt: string | null; sha256: string; rights: Rights; round: number; decisionAllowed: boolean };
const validId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const validDigest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const failure = (status: Failure['status'], error: Failure['body']['error']): Failure => ({ status, body: { error } });

export function validMediaRights(data: unknown): data is MediaRightsInput {
  if (!record(data) || !validId(data.id)) return false;
  const fields = Object.keys(data).sort().join(',');
  if (data.command === 'get') return fields === 'command,id';
  return (
    data.command === 'decide' &&
    fields === 'command,confirmed,decision,id,round,sha256' &&
    data.confirmed === true &&
    (data.decision === 'authorize' || data.decision === 'revoke') &&
    (data.round === 0 || validId(data.round)) &&
    validDigest(data.sha256)
  );
}

function mediaRow(row: Record<string, unknown>, id: number): row is MediaRow & Record<string, unknown> {
  return validId(row.id) && row.id === id && validId(row.owner_id) &&
    (row.title === null || typeof row.title === 'string') && (row.alt === null || typeof row.alt === 'string') &&
    validDigest(row.sha256) && (row.rights === 'authorized' || row.rights === 'restricted') &&
    (row._status === 'draft' || row._status === 'published');
}
function historyRow(row: unknown): row is HistoryRow {
  return record(row) && validId(row.round) && (row.decision === 'authorize' || row.decision === 'revoke') && validDigest(row.sha256);
}
function canDecide(actor: NativeMfaActor, row: MediaRow): boolean {
  return permitsNativeAction(actor, 'media.decide', { ownerId: row.owner_id });
}
function project(row: MediaRow, actor: NativeMfaActor, round: number): Projection {
  return {
    id: row.id,
    title: row.title,
    alt: row.alt,
    sha256: row.sha256,
    rights: row.rights,
    round,
    decisionAllowed: canDecide(actor, row),
  };
}

// Somente no callback transacional MFA. O lock da mídia sincroniza também o catálogo.
export async function runMediaRights(client: MediaRightsClient, actor: NativeMfaActor, data: unknown): Promise<false | Failure | { status: 200; body: Projection }> {
  if (!validMediaRights(data)) return failure(400, 'invalid_request');
  if (!permitsNativeAction(actor, 'admin.access')) return false;
  const result = await client.query(
    `SELECT m.id, m.owner_id, m.title, m.alt, m.rights, m._status,
      encode(b.digest, 'hex') AS sha256
    FROM public.media m JOIN ntc_security.media_blobs b
      ON b.media_id = m.id AND b.owner_id = m.owner_id
    WHERE m.id = $1 AND m.mime_type = 'image/png'
      AND m.filename IS NOT NULL AND m.filesize = octet_length(b.bytes)
    FOR UPDATE OF m`,
    [data.id],
  );
  const row = result.rows[0];
  if (!record(row) || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  if (result.rowCount !== 1 || result.rows.length !== 1 || !mediaRow(row, data.id)) return failure(409, 'conflict');
  const history = await client.query(
    `SELECT round, decision, encode(digest, 'hex') AS sha256
    FROM ntc_security.media_rights_decisions WHERE media_id = $1
    ORDER BY round DESC LIMIT 1`,
    [row.id],
  );
  const latest = history.rows[0];
  if (history.rowCount !== history.rows.length || history.rows.length > 1 ||
      (history.rows.length === 1 && !historyRow(latest))) return failure(409, 'conflict');
  const previous = historyRow(latest) ? latest : null;
  const round = previous?.round ?? 0;
  const authorized = !previous || previous.decision === 'authorize';
  const expectedRights = authorized ? 'authorized' : 'restricted';
  const expectedStatus = authorized ? 'published' : 'draft';
  if (
    row.rights !== expectedRights ||
    row._status !== expectedStatus ||
    (previous && previous.sha256 !== row.sha256)
  ) {
    return failure(409, 'conflict');
  }
  if (data.command === 'get') return { status: 200, body: project(row, actor, round) };
  if (!canDecide(actor, row)) return failure(403, 'forbidden');
  if (data.round !== round || data.sha256 !== row.sha256 || round >= 2147483647) {
    return failure(409, 'conflict');
  }
  const authorizing = data.decision === 'authorize';
  if (authorizing === authorized) return failure(409, 'conflict');
  // Usar valores fixos para que o PostgreSQL infira os tipos enum nativos.
  const change = authorizing
    ? "UPDATE public.media SET rights = 'authorized', _status = 'published'"
    : "UPDATE public.media SET rights = 'restricted', _status = 'draft'";
  const updated = await client.query(
    change + ', updated_at = clock_timestamp() WHERE id = $1 AND owner_id = $2',
    [row.id, row.owner_id],
  );
  if (updated.rowCount !== 1) throw new Error('Decisão de mídia não confirmada.');
  const recorded = await client.query(
    `INSERT INTO ntc_security.media_rights_decisions
      (media_id, round, owner_id, reviewer_id, digest, decision, evidence)
    VALUES ($1, $2, $3, $4, decode($5, 'hex'), $6, $7)`,
    [row.id, round + 1, row.owner_id, actor.id, row.sha256, data.decision, 'manual-availability'],
  );
  if (recorded.rowCount !== 1) throw new Error('Histórico de mídia não confirmado.');
  const action = authorizing ? 'media.authorize' : 'media.revoke';
  await auditSecurity(client, action, 'accepted', actor.id, row.id);
  const rights = authorizing ? 'authorized' : 'restricted';
  return { status: 200, body: project({ ...row, rights }, actor, round + 1) };
}
