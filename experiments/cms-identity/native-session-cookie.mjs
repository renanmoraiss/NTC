export const cookiePrefix = 'ntc-native-ci';

// JWT nativo não precisa de decodificação de cookie. Rejeitar duplicidade e ambiguidade.
export function readSessionCookie(header) {
  if (typeof header !== 'string' || header.length > 8192 || header.includes(',')) return null;
  const name = cookiePrefix + '-token';
  const matches = [];
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    const key = (separator === -1 ? pair : pair.slice(0, separator)).trim();
    if (key === name) matches.push(separator === -1 ? '' : pair.slice(separator + 1));
  }
  if (matches.length !== 1) return null;
  const token = matches[0];
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ? token : null;
}
