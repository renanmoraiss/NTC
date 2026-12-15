import { randomUUID } from 'node:crypto';

const actions = new Set([
  'login',
  'logout',
  'enroll',
  'activate',
  'verify',
  'recover',
  'regenerate',
  'authorize',
  'draft.create',
  'draft.update',
  'draft.restore',
  'draft.repair',
  'content.publish',
  'content.unpublish',
  'draft.submit',
  'review.approve',
  'review.reject',
  'review.return',
  'media.ingest',
  'media.authorize',
  'media.revoke',
  'revoke-others',
  'account.role',
  'account.status',
  'http.denial',
  'http.error',
  'limit.origin',
  'limit.account',
]);
const outcomes = new Set(['accepted', 'denied', 'error']);
const validId = (id) => id === null || (Number.isSafeInteger(id) && id > 0 && id <= 2147483647);

// Contrato fechado: nenhum campo livre, e-mail, token, IP, segredo ou mensagem.
export function securityEvent(action, outcome, actorId = null, targetId = null) {
  if (!actions.has(action) || !outcomes.has(outcome) || !validId(actorId) || !validId(targetId)) {
    throw new Error('Evento de segurança inválido.');
  }
  return [randomUUID(), action, outcome, actorId, targetId];
}

export const insertSecurityEvent =
  'INSERT INTO ntc_security.events(id, action, outcome, actor_id, target_id) VALUES ($1, $2, $3, $4, $5)';

export async function auditSecurity(client, action, outcome, actorId, targetId) {
  const values = securityEvent(action, outcome, actorId, targetId);
  const result = await client.query(insertSecurityEvent, values);
  if (result.rowCount !== 1) throw new Error('Auditoria não confirmada.');
}
