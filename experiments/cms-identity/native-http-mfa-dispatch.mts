import { createHmac, timingSafeEqual } from 'node:crypto';
import type { BinaryLike, KeyObject } from 'node:crypto';

type Actor = { id: number | string; role: string };
type Session = { sid: string };
type Token = { token: string; tokenExpiration: number; recoveryCodes?: string[] };
type Mfa = {
  revokeOthers(token: string): Promise<unknown>;
  authorize<T = never>(
    token: string,
    action: 'admin.access' | 'audit.read',
    resource?: undefined,
    work?: (client: unknown, actor: Actor) => T,
  ): Promise<boolean | T>;
  begin(token: string): Promise<unknown>;
  activate(token: string, code: unknown): Promise<false | Token>;
  prove(token: string, code: unknown): Promise<false | Token>;
  recover(token: string, code: unknown): Promise<false | Token>;
  regenerate(token: string, code: unknown): Promise<false | Token>;
};
type Ports = {
  response(status: number, body: unknown): Response;
  navigation(actor: Actor): unknown;
  cookie(token: string, expiration: number): string;
  denied(): Error;
};

// Presentation binding only; persistent session authorization remains mandatory.
export function draftSessionBinding(
  key: BinaryLike | KeyObject,
  scope: string,
  actor: Actor,
  session: Session,
): string {
  return createHmac('sha256', key)
    .update(JSON.stringify(['ntc:draft-session:v1', scope, actor.id, actor.role, session.sid]))
    .digest('hex');
}

export function matchesDraftSession(expected: string, actual: string): boolean {
  const hex = /^[a-f0-9]{64}$/;
  return (
    hex.test(expected) &&
    hex.test(actual) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'))
  );
}

// All ports are supplied by the trusted HTTP adapter, never by request data.
export async function dispatchNativeMfa(
  path: string,
  data: Record<string, unknown>,
  token: string,
  mfa: Mfa,
  ports: Ports,
): Promise<Response> {
  const { response } = ports;
  if (path === '/api/ntc/sessions/revoke-others') {
    const result = await mfa.revokeOthers(token);
    return result ? response(200, result) : response(403, { error: 'forbidden' });
  }
  if (path === '/api/ntc/admin/navigation') {
    const navigation = await mfa.authorize(token, 'admin.access', undefined, (_client, actor) =>
      ports.navigation(actor),
    );
    return navigation ? response(200, navigation) : response(403, { error: 'forbidden' });
  }
  if (path === '/api/ntc/access' || path === '/api/ntc/audit-access') {
    const action = path === '/api/ntc/access' ? 'admin.access' : 'audit.read';
    const allowed = await mfa.authorize(token, action);
    return allowed ? response(200, { allowed: true }) : response(403, { error: 'forbidden' });
  }
  if (path === '/api/ntc/mfa/enroll') {
    const pending = await mfa.begin(token);
    if (!pending) throw ports.denied();
    return response(200, pending);
  }
  let result: false | Token;
  switch (path) {
    case '/api/ntc/mfa/activate':
      result = await mfa.activate(token, data.code);
      break;
    case '/api/ntc/mfa/verify':
      result = await mfa.prove(token, data.code);
      break;
    case '/api/ntc/mfa/recover':
      result = await mfa.recover(token, data.code);
      break;
    case '/api/ntc/mfa/regenerate':
      result = await mfa.regenerate(token, data.code);
      break;
    default:
      return response(404, { error: 'not_found' });
  }
  if (!result || typeof result.token !== 'string') throw ports.denied();
  const body: { assurance: 'mfa'; recoveryCodes?: string[] } = { assurance: 'mfa' };
  if (result.recoveryCodes) body.recoveryCodes = result.recoveryCodes;
  const safe = response(200, body);
  safe.headers.append('Set-Cookie', ports.cookie(result.token, result.tokenExpiration));
  return safe;
}
