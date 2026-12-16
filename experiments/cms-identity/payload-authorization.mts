import { canPerform } from './authorization.mts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const version = /^[1-9][0-9]{0,18}$/;
const ownedActions = new Set(['draft.read', 'draft.update', 'draft.submit']);
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
type Dependencies = {
  resolveVerifiedSession?(req: Row): Promise<unknown>;
  loadDraftOwner?(req: Row, resourceId: string): Promise<unknown>;
};

function isId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value) && value.length === 36;
}

function isVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    version.test(value) &&
    BigInt(value) <= 9223372036854775807n &&
    BigInt(value).toString() === value
  );
}

function future(value: unknown, now: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > now;
}

// A resolução de sessão é uma dependência interna confiável, ainda não implementada.
// Nunca usar req.user, req.context, body ou headers como prova de identidade.
export function createPayloadAuthorization({
  resolveVerifiedSession = async () => null,
  loadDraftOwner = async () => null,
}: Dependencies = {}) {
  async function authorize(req: unknown, action: unknown, resourceId?: unknown): Promise<boolean> {
    try {
      if (!isRow(req) || typeof action !== 'string') return false;

      const verified = await resolveVerifiedSession(req);
      if (!isRow(verified) || !isRow(verified.account) || !isRow(verified.session)) return false;
      const { account, session } = verified;
      const now = Date.now();
      if (
        !isId(account.id) ||
        !isId(session.id) ||
        session.accountId !== account.id ||
        !isVersion(account.securityVersion) ||
        session.securityVersion !== account.securityVersion ||
        session.revokedAt !== null ||
        session.assurance !== 'mfa' ||
        !future(session.absoluteExpiresAt, now) ||
        !future(session.idleExpiresAt, now)
      ) {
        return false;
      }

      const actor = {
        id: account.id,
        role: account.role,
        status: account.status,
        assurance: session.assurance,
      };
      if (!canPerform(actor, 'admin.access')) return false;

      if (ownedActions.has(action)) {
        if (!isId(resourceId)) return false;
        const ownerId = await loadDraftOwner(req, resourceId);
        if (!isId(ownerId)) return false;
        const checkedAt = Date.now();
        if (
          !future(session.absoluteExpiresAt, checkedAt) ||
          !future(session.idleExpiresAt, checkedAt)
        ) {
          return false;
        }
        return canPerform(actor, action, { ownerId });
      }

      return canPerform(actor, action);
    } catch {
      // Falha de resolução não autoriza nem revela a exceção ao cliente.
      return false;
    }
  }

  return {
    authorize,
    adminAccess: (args: unknown): Promise<boolean> => authorize(isRow(args) ? args.req : undefined, 'admin.access'),
  };
}
