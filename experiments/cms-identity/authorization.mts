// Contrato de capacidades; não é um autenticador nem um middleware HTTP.
// O chamador futuro deve construir o ator e o recurso a partir de dados confiáveis.
const roles = new Set(['administrator', 'editor', 'author']);
type Policy = 'all' | 'administrator' | 'editor' | 'owned-or-editor';

const permissions = new Map<string, Policy>([
  ['admin.access', 'all'],
  ['account.invite', 'administrator'],
  ['account.change-role', 'administrator'],
  ['account.suspend', 'administrator'],
  ['session.revoke-other', 'administrator'],
  ['audit.read', 'administrator'],
  ['draft.create', 'all'],
  ['draft.read', 'owned-or-editor'],
  ['draft.update', 'owned-or-editor'],
  ['draft.submit', 'owned-or-editor'],
  ['review.decide', 'editor'],
  ['content.publish', 'editor'],
]);

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function canPerform(actor: unknown, action: unknown, resource?: unknown): boolean {
  if (
    !isRecord(actor) ||
    !isIdentifier(actor.id) ||
    typeof actor.role !== 'string' ||
    !roles.has(actor.role) ||
    actor.status !== 'active' ||
    actor.assurance !== 'mfa' ||
    typeof action !== 'string'
  ) {
    return false;
  }

  const policy = permissions.get(action);

  if (policy === 'all') {
    return true;
  }

  if (policy === 'administrator') {
    return actor.role === 'administrator';
  }

  if (policy === 'editor') {
    return actor.role === 'administrator' || actor.role === 'editor';
  }

  if (policy === 'owned-or-editor') {
    if (!isRecord(resource) || !isIdentifier(resource.ownerId)) {
      return false;
    }

    return (
      actor.role === 'administrator' || actor.role === 'editor' || actor.id === resource.ownerId
    );
  }

  return false;
}
