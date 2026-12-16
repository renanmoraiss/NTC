// Política de acesso pura. Não autentica credenciais nem comprova MFA.
export const nativeRoles = Object.freeze(['administrator', 'editor', 'author'] as const);
export const nativeStates = Object.freeze(['active', 'suspended'] as const);
export type NativeRole = (typeof nativeRoles)[number];
export type NativeAccountState = (typeof nativeStates)[number];
export type NativeIdentityId = string | number;
export type NativeMfaActor = {
  id: NativeIdentityId;
  role: NativeRole;
  status: 'active';
  assurance: 'mfa';
};
export type NativeOwnedResource = { ownerId: NativeIdentityId };
export type NativeAction =
  | 'admin.access'
  | 'draft.create' | 'draft.read' | 'draft.update' | 'draft.submit'
  | 'media.ingest' | 'media.decide'
  | 'account.invite' | 'account.change-role' | 'account.suspend'
  | 'session.revoke-other' | 'audit.read'
  | 'review.decide' | 'content.publish';

function property(value: unknown, key: string): unknown {
  if ((typeof value === 'object' && value !== null) || typeof value === 'function')
    return Reflect.get(value, key);
  return undefined;
}

function validId(id: unknown): id is NativeIdentityId {
  return (
    (typeof id === 'string' && id.length > 0 && id.trim() === id) ||
    (typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
  );
}

export function isNativeRole(value: unknown): value is NativeRole {
  return nativeRoles.some((role) => role === value);
}

// Recebe somente fatos revalidados pelo servidor. O predicado não prova
// autenticidade desses fatos e não substitui a fronteira de sessão.
export function permitsNativeAction(actor: unknown, action: unknown, resource?: unknown): boolean {
  const id = property(actor, 'id');
  const role = property(actor, 'role');
  if (!validId(id) || !isNativeRole(role) ||
      property(actor, 'status') !== 'active' || property(actor, 'assurance') !== 'mfa')
    return false;

  const administrator = role === 'administrator';
  const reviewer = administrator || role === 'editor';

  switch (action) {
    case 'admin.access':
    case 'draft.create':
    case 'media.ingest':
      return true;
    case 'account.invite':
    case 'account.change-role':
    case 'account.suspend':
    case 'session.revoke-other':
    case 'audit.read':
      return administrator;
    case 'draft.read':
    case 'draft.update':
    case 'draft.submit': {
      const ownerId = property(resource, 'ownerId');
      return validId(ownerId) && (reviewer || id === ownerId);
    }
    case 'media.decide':
      return reviewer && validId(property(resource, 'ownerId'));
    case 'review.decide':
    case 'content.publish':
      return reviewer;
    default:
      return false;
  }
}
