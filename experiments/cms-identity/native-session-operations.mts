type TransactionId = string | number;
type Request = { transactionID?: unknown };
type Guard = <T>(work: () => Promise<T>) => Promise<T>;

// Only the trusted Payload adapter supplies the request factories and operations.
export async function loginInNativeTransaction<R extends Request>(
  id: TransactionId,
  guard: Guard,
  createRequest: (id: TransactionId) => Promise<R>,
  login: (req: R) => Promise<{ token?: unknown }>,
): Promise<unknown> {
  const req = await guard(() => createRequest(id));
  if (req.transactionID !== id) return null;
  const result = await guard(() => login(req));
  return req.transactionID === id ? result.token : null;
}

export async function logoutInNativeTransaction<R extends Request>(
  id: TransactionId,
  guard: Guard,
  createRequest: (id: TransactionId) => Promise<R>,
  logout: (req: R) => Promise<unknown>,
): Promise<boolean> {
  const req = await guard(() => createRequest(id));
  if (req.transactionID !== id) return false;
  const result = await guard(() => logout(req));
  return Boolean(result && req.transactionID === id);
}
