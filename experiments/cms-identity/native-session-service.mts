import { readNativeLoginInput } from './native-identity-inputs.mts';

export class SessionDenied extends Error {
  constructor() {
    super('Sessão recusada.');
    this.name = 'SessionDenied';
  }
}

export type AuthenticatedUser = { id: number; _sid: string; role: unknown };
type SessionAction = 'login' | 'logout';
export type NativeSessionTransaction<U extends AuthenticatedUser> = {
  account(email: string): Promise<unknown>;
  login(email: string, password: string): Promise<unknown>;
  authenticate(token: unknown): Promise<U | null>;
  present(user: U): Promise<boolean>;
  logout(user: U): Promise<boolean>;
  audit(action: SessionAction, id: number): Promise<void>;
};
export type NativeSessionDependencies<U extends AuthenticatedUser> = {
  serial<T>(work: () => Promise<T>): Promise<T>;
  transaction<T>(work: (tx: NativeSessionTransaction<U>) => Promise<T>): Promise<T>;
  requireClosed(): void;
  authenticate(token: unknown): Promise<U | null>;
  persisted(user: U): Promise<boolean>;
  absent(id: number, sid: string): Promise<boolean>;
};

function eligibleAccountId(row: unknown): number | null {
  if (typeof row !== 'object' || row === null || !('id' in row) ||
      typeof row.id !== 'number' || !Number.isSafeInteger(row.id) ||
      !('status' in row) || row.status !== 'active' ||
      !('_verified' in row) || row._verified !== true) return null;
  return row.id;
}

// Dependências internas fixadas pelo adaptador Payload, nunca pelo transporte.
export function createNativeSessionService<U extends AuthenticatedUser>(deps: NativeSessionDependencies<U>) {
  async function login(input: unknown, audit = false): Promise<{ token: string }> {
    const data = readNativeLoginInput(input);
    if (!data) throw new SessionDenied();
    return deps.serial(async () => {
      const result = await deps.transaction(async (tx) => {
        const id = eligibleAccountId(await tx.account(data.email));
        if (id === null) throw new SessionDenied();
        const token = await tx.login(data.email, data.password);
        if (typeof token !== 'string') throw new SessionDenied();
        const user = await tx.authenticate(token);
        if (!user || user.id !== id) throw new SessionDenied();
        if (audit) await tx.audit('login', user.id);
        return { token, id: user.id, sid: user._sid };
      });
      // Não devolver JWT cuja sessão não foi confirmada após commit.
      const user = await deps.authenticate(result.token);
      if (!user || user.id !== result.id || user._sid !== result.sid || !(await deps.persisted(user))) {
        throw new SessionDenied();
      }
      return { token: result.token };
    });
  }

  async function logout(token: unknown, audit = false): Promise<true> {
    return deps.serial(async () => {
      const user = await deps.transaction(async (tx) => {
        const authenticated = await tx.authenticate(token);
        if (!authenticated || !(await tx.present(authenticated))) throw new SessionDenied();
        if (!(await tx.logout(authenticated))) throw new SessionDenied();
        if (audit) await tx.audit('logout', authenticated.id);
        return { id: authenticated.id, sid: authenticated._sid };
      });
      // Confirmar ausência física, mesmo se a conta foi suspensa após commit.
      if (!(await deps.absent(user.id, user.sid))) throw new SessionDenied();
      return true as const;
    });
  }

  async function inspect(token: unknown): Promise<{ id: number; role: U['role']; assurance: 'password' } | null> {
    deps.requireClosed();
    const user = await deps.authenticate(token);
    if (!user || !(await deps.persisted(user))) return null;
    return { id: user.id, role: user.role, assurance: 'password' };
  }

  return { login, logout, inspect };
}
