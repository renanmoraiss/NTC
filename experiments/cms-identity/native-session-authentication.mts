import { isNativeSessionToken } from './native-identity-inputs.mts';

type TransactionId = string | number | undefined;
type Guard = <T>(work: () => Promise<T>) => Promise<T>;
type Request = { transactionID?: unknown };
type User = {
  collection?: unknown;
  status?: unknown;
  _verified?: unknown;
  id?: unknown;
  _sid?: unknown;
};
type Ports<R extends Request, U extends User> = {
  createRequest(headers: Headers, transactionID: TransactionId): Promise<R>;
  authenticate(headers: Headers, req: R): Promise<{ user?: U | null }>;
};
type VerifiedUser<U> = U & { id: number; _sid: string };

function isVerifiedUser<U extends User>(user: U | null | undefined): user is VerifiedUser<U> {
  return (
    user?.collection === 'users' &&
    user.status === 'active' &&
    user._verified === true &&
    typeof user.id === 'number' &&
    Number.isSafeInteger(user.id) &&
    typeof user._sid === 'string'
  );
}

// The ports and guard are supplied only by the trusted Payload adapter.
export async function authenticateNativeSession<R extends Request, U extends User>(
  token: unknown,
  transactionID: TransactionId,
  ports: Ports<R, U>,
  guard: Guard = (work) => work(),
): Promise<VerifiedUser<U> | null> {
  if (!isNativeSessionToken(token)) return null;
  const headers = new Headers({ Authorization: 'Bearer ' + token, DisableAutologin: 'true' });
  const req = await guard(() => ports.createRequest(headers, transactionID));
  if (transactionID !== undefined && req.transactionID !== transactionID) return null;
  const { user } = await guard(() => ports.authenticate(headers, req));
  if (transactionID !== undefined && req.transactionID !== transactionID) return null;
  return isVerifiedUser(user) ? user : null;
}
