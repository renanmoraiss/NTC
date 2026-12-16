import { randomUUID } from 'node:crypto';

const actionNames = [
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
] as const;
const outcomeNames = ['accepted', 'denied', 'error'] as const;
export type SecurityAction = typeof actionNames[number];
export type SecurityOutcome = typeof outcomeNames[number];
export type SecurityEvent = [string, SecurityAction, SecurityOutcome, number | null, number | null];
export type AuditClient = {
  query(sql: string, values: SecurityEvent): Promise<{ rowCount: number | null }>;
};
const actions = new Set<string>(actionNames);
const outcomes = new Set<string>(outcomeNames);
const validAction = (value: unknown): value is SecurityAction => typeof value === 'string' && actions.has(value);
const validOutcome = (value: unknown): value is SecurityOutcome => typeof value === 'string' && outcomes.has(value);
const validId = (id: unknown): id is number | null => id === null ||
  (typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id <= 2147483647);

// Contrato fechado: nenhum campo livre, e-mail, token, IP, segredo ou mensagem.
export function securityEvent(action: unknown, outcome: unknown, actorId: unknown = null,
  targetId: unknown = null): SecurityEvent {
  if (!validAction(action) || !validOutcome(outcome) || !validId(actorId) || !validId(targetId)) {
    throw new Error('Evento de segurança inválido.');
  }
  return [randomUUID(), action, outcome, actorId, targetId];
}

export const insertSecurityEvent =
  'INSERT INTO ntc_security.events(id, action, outcome, actor_id, target_id) VALUES ($1, $2, $3, $4, $5)';

export async function auditSecurity(client: AuditClient, action: unknown, outcome: unknown,
  actorId: unknown = null, targetId: unknown = null): Promise<void> {
  const values = securityEvent(action, outcome, actorId, targetId);
  const result = await client.query(insertSecurityEvent, values);
  if (result.rowCount !== 1) throw new Error('Auditoria não confirmada.');
}
