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

export function describeNativeFailure(error) {
  const details = [];
  const visited = new Set();
  for (let current = error; current && !visited.has(current); current = current.cause) {
    if (details.length >= 4) break;
    visited.add(current);
    const name = names.has(current.name) ? current.name : 'unknown';
    const code = codes.has(current.code) ? current.code : 'unknown';
    const status = [400, 401, 403, 404, 409, 422, 423, 429, 500].includes(current.status)
      ? current.status
      : 'unknown';
    details.push(name + '/' + code + '/' + status);
  }
  return details.join(' -> ') || 'unknown';
}
