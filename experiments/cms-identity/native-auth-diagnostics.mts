// Somente metadados conhecidos; nunca serializar erro, mensagem, query ou parâmetros.
const names = new Set([
  'APIError',
  'AccountChangeDenied',
  'AssertionError',
  'AuthenticationError',
  'DatabaseError',
  'DrizzleQueryError',
  'Error',
  'Forbidden',
  'LockedAuth',
  'NativeTotpEnvelopeError',
  'NotFound',
  'SessionDenied',
  'TypeError',
  'UnverifiedEmail',
  'ValidationError',
]);
const codes = new Set([
  'ERR_ASSERTION',
  '23502',
  '23503',
  '23505',
  '23514',
  '22P02',
  '25P02',
  '40001',
  '40P01',
  '42501',
  '42703',
  '42804',
  '42883',
  '42P01',
  '42P02',
  '55P03',
  '57014',
  'ECONNREFUSED',
  'ETIMEDOUT',
]);

// Read only the four known properties, preserving traversal of ordinary errors and causes.
function property(value: unknown, key: string): unknown {
  if ((typeof value === 'object' && value !== null) || typeof value === 'function') {
    return Reflect.get(value, key);
  }
  return undefined;
}

export function describeNativeFailure(error: unknown): string {
  const details: string[] = [];
  const visited = new Set<unknown>();
  for (let current = error; current && !visited.has(current); current = property(current, 'cause')) {
    if (details.length >= 4) break;
    visited.add(current);
    const rawName = property(current, 'name');
    const rawCode = property(current, 'code');
    const rawStatus = property(current, 'status');
    const name = typeof rawName === 'string' && names.has(rawName) ? rawName : 'unknown';
    const code = typeof rawCode === 'string' && codes.has(rawCode) ? rawCode : 'unknown';
    const status = typeof rawStatus === 'number' && [400, 401, 403, 404, 409, 422, 423, 429, 500].includes(rawStatus)
      ? rawStatus
      : 'unknown';
    details.push(name + '/' + code + '/' + status);
  }
  return details.join(' -> ') || 'unknown';
}
