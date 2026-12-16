import { readSessionCookie } from './native-session-cookie.mts';

type HeaderReader = Pick<Headers, 'get' | 'has'>;

// Filtro de transporte; o token retornado ainda exige autenticação e MFA no servidor.
// origin é a configuração local validada, nunca um valor controlado pelo request.
export function readNativeAdminToken(headers: HeaderReader, origin: string): string | null {
  const host = new URL(origin).host;
  if (
    headers.get('host') !== host ||
    (headers.has('origin') && headers.get('origin') !== origin) ||
    headers.has('forwarded') ||
    headers.has('authorization') ||
    headers.has('x-http-method-override') ||
    headers.has('x-payload-http-method-override') ||
    headers.get('sec-fetch-site') === 'cross-site'
  ) {
    return null;
  }
  for (const [name, expected] of [
    ['x-forwarded-host', host],
    ['x-forwarded-proto', 'http'],
    ['x-forwarded-port', '3201'],
  ] as const) {
    if (headers.has(name) && headers.get(name) !== expected) return null;
  }
  return readSessionCookie(headers.get('cookie'));
}
