import { createNativeSessionQueue, type SessionSqlClient } from './native-session-execution.mts';
import { createNativeSessionService, type AuthenticatedUser, type NativeSessionTransaction } from './native-session-service.mts';
import type { NativeLockedSession } from './native-mfa-rows.mts';

type LockedWork<T> = (client: SessionSqlClient, session: NativeLockedSession) => Promise<T>;
type Ports<P extends object, U extends AuthenticatedUser> = {
  requireClosed(payload: P): void;
  authenticate(payload: P, token: unknown): Promise<U | null>;
  persisted(payload: P, user: U): Promise<boolean>;
  absent(payload: P, id: number, sid: string): Promise<boolean>;
  transaction<T>(payload: P, work: (tx: NativeSessionTransaction<U>) => Promise<T>): Promise<T>;
  locked<T>(payload: P, token: unknown, work: LockedWork<T>): Promise<T>;
};

// One adapter per trusted framework binding. Never construct from HTTP input.
export function createNativeSessionAdapter<P extends object, U extends AuthenticatedUser>(
  ports: Ports<P, U>,
) {
  const enqueue = createNativeSessionQueue();

  async function serial<T>(payload: P, work: () => Promise<T>): Promise<T> {
    ports.requireClosed(payload);
    return enqueue(payload, work);
  }

  function service(payload: P) {
    return createNativeSessionService<U>({
      serial: (work) => serial(payload, work),
      requireClosed: () => ports.requireClosed(payload),
      authenticate: (token) => ports.authenticate(payload, token),
      persisted: (user) => ports.persisted(payload, user),
      absent: (id, sid) => ports.absent(payload, id, sid),
      transaction: (work) => ports.transaction(payload, work),
    });
  }

  return {
    async loginNativeSession(payload: P, input: unknown, audit = false) {
      return service(payload).login(input, audit);
    },
    async logoutNativeSession(payload: P, token: unknown, audit = false) {
      return service(payload).logout(token, audit);
    },
    async inspectNativeSession(payload: P, token: unknown) {
      return service(payload).inspect(token);
    },
    async withNativeSessionLock<T>(payload: P, token: unknown, work: LockedWork<T>): Promise<T> {
      return serial(payload, () => ports.locked(payload, token, work));
    },
  };
}
