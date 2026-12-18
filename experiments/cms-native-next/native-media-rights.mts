import { permitsNativeAction } from '../cms-identity/native-access-policy.mts';
import type { NativeMfaActor } from '../cms-identity/native-access-policy.mts';
import { auditSecurity } from '../cms-identity/native-security-events.mts';
import { validReferenceId } from './native-draft-structure-contract.mts';

type Actor = NativeMfaActor & { id: number };
type Decision = 'authorize' | 'revoke';
export type MediaRightsCommand =
  | { command: 'get'; id: number }
  | {
      command: 'decide';
      confirmed: true;
      decision: Decision;
      id: number;
      round: number;
      sha256: string;
    };
type Rights = 'authorized' | 'restricted';
type MediaRow = {
  id: number;
  owner_id: number;
  title: string | null;
  alt: string | null;
  sha256: string;
  rights: Rights;
  _status: 'draft' | 'published';
};
type DecisionRow = { round: number; decision: Decision; sha256: string };
type QueryResult = { rowCount: number | null; rows: unknown[] };
type Client = {
  query(sql: string, values: (number | string | null)[]): Promise<QueryResult>;
};
type Failure = {
  status: 400 | 403 | 404 | 409;
  body: { error: 'invalid_request' | 'forbidden' | 'not_found' | 'conflict' };
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const validDigest = (value: unknown): value is string =>
  typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value);
const isDecision = (value: unknown): value is Decision =>
  value === 'authorize' || value === 'revoke';
const failure = (status: Failure['status'], error: Failure['body']['error']): Failure => ({
  status,
  body: { error },
});

export function validMediaRights(data: unknown): data is MediaRightsCommand {
  if (!isRow(data) || !validReferenceId(data.id)) return false;
  const fields = Object.keys(data).sort().join(',');
  if (data.command === 'get') return fields === 'command,id';
  return (
    data.command === 'decide' &&
    fields === 'command,confirmed,decision,id,round,sha256' &&
    data.confirmed === true &&
    isDecision(data.decision) &&
    (data.round === 0 || validReferenceId(data.round)) &&
    validDigest(data.sha256)
  );
}

function validMediaRow(value: Record<string, unknown>, requestedId: number): value is MediaRow {
  return (
    value.id === requestedId &&
    validReferenceId(value.owner_id) &&
    (value.title === null || typeof value.title === 'string') &&
    (value.alt === null || typeof value.alt === 'string') &&
    validDigest(value.sha256) &&
    (value.rights === 'authorized' || value.rights === 'restricted') &&
    (value._status === 'draft' || value._status === 'published')
  );
}

function latestDecision(history: QueryResult): DecisionRow | null | false {
  if (history.rowCount === 0 && history.rows.length === 0) return null;
  const row = history.rows[0];
  if (
    history.rowCount !== 1 ||
    history.rows.length !== 1 ||
    !isRow(row) ||
    !validReferenceId(row.round) ||
    !isDecision(row.decision) ||
    !validDigest(row.sha256)
  )
    return false;
  return { round: row.round, decision: row.decision, sha256: row.sha256 };
}

function canDecide(actor: Actor, row: MediaRow) {
  return permitsNativeAction(actor, 'media.decide', { ownerId: row.owner_id });
}

function project(row: MediaRow, actor: Actor, round: number) {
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

type RightsResult = { status: 200; body: ReturnType<typeof project> } | Failure | false;

// Somente no callback transacional MFA. O lock da mídia sincroniza também o catálogo.
export async function runMediaRights(
  client: Client,
  actor: Actor,
  data: unknown,
): Promise<RightsResult> {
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
  if (!isRow(row) || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  if (result.rowCount !== 1 || result.rows.length !== 1 || !validMediaRow(row, data.id)) {
    return failure(409, 'conflict');
  }
  const history = await client.query(
    `SELECT round, decision, encode(digest, 'hex') AS sha256
    FROM ntc_security.media_rights_decisions WHERE media_id = $1
    ORDER BY round DESC LIMIT 1`,
    [row.id],
  );
  const latest = latestDecision(history);
  if (latest === false) return failure(409, 'conflict');
  const round = latest?.round ?? 0;
  const authorized = !latest || latest.decision === 'authorize';
  const expectedRights = authorized ? 'authorized' : 'restricted';
  const expectedStatus = authorized ? 'published' : 'draft';
  if (
    row.rights !== expectedRights ||
    row._status !== expectedStatus ||
    (latest && latest.sha256 !== row.sha256)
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
