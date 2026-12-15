import { permitsNativeAction } from './native-identity-boundary.mjs';
import { auditSecurity } from './native-security-events.mjs';

const validId = (value) => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const validDigest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validEvidence = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{2,119}$/.test(value);
const failure = (status, error) => ({ status, body: { error } });

export function validMediaRights(data) {
  if (!data || !validId(data.id)) return false;
  const fields = Object.keys(data).sort().join(',');
  if (data.command === 'get') return fields === 'command,id';
  return (
    data.command === 'decide' &&
    fields === 'command,confirmed,decision,evidence,id,round,sha256' &&
    data.confirmed === true &&
    ['authorize', 'revoke'].includes(data.decision) &&
    (data.round === 0 || validId(data.round)) &&
    validDigest(data.sha256) &&
    validEvidence(data.evidence)
  );
}

function canDecide(actor, row) {
  return permitsNativeAction(actor, 'media.decide', { ownerId: row.owner_id });
}

function project(row, actor, round) {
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
export async function runMediaRights(client, actor, data) {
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
  if (!row || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  const history = await client.query(
    `SELECT round, decision, encode(digest, 'hex') AS sha256
    FROM ntc_security.media_rights_decisions WHERE media_id = $1
    ORDER BY round DESC LIMIT 1`,
    [row.id],
  );
  const latest = history.rows[0];
  const round = latest?.round ?? 0;
  const authorized = latest?.decision === 'authorize';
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
    [row.id, round + 1, row.owner_id, actor.id, row.sha256, data.decision, data.evidence],
  );
  if (recorded.rowCount !== 1) throw new Error('Histórico de mídia não confirmado.');
  const action = authorizing ? 'media.authorize' : 'media.revoke';
  await auditSecurity(client, action, 'accepted', actor.id, row.id);
  const rights = authorizing ? 'authorized' : 'restricted';
  return { status: 200, body: project({ ...row, rights }, actor, round + 1) };
}
