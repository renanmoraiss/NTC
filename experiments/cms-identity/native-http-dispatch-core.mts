import { draftSessionBinding, matchesDraftSession } from './native-http-mfa-dispatch.mts';

type Data = Record<string, unknown>;
type Parsed = { ok: false; response: Response } | {
  ok: true;
  path: string;
  data: Data;
  login: boolean;
  content: boolean;
  draft: boolean;
  rights: boolean;
};
type Actor = Parameters<typeof draftSessionBinding>[2];
type Session = Parameters<typeof draftSessionBinding>[3];
type Work<Client, T> = (client: Client, actor: Actor, session: Session) => T | Promise<T>;
type Result = { status: number; body: unknown };
export type Authorization<Client> = {
  authorize<T>(token: string, action: 'admin.access' | 'draft.create', resource: undefined,
    work: Work<Client, T>): Promise<boolean | T>;
};
type Options<Client> = {
  admissionKey: Parameters<typeof draftSessionBinding>[0];
  scope: string;
  contentReader?: { read(client: Client, actor: Actor, data: Data): unknown };
  draftWriter?: { run(client: Client, actor: Actor, data: Data): Result | Promise<Result> };
  mediaRights?: { run(client: Client, actor: Actor, data: Data): Result | Promise<Result> };
};
type Ports<Payload, Cookies, Client, Mfa extends Authorization<Client>> = {
  load(): Promise<Payload>;
  admit(payload: Payload, key: Options<Client>['admissionKey'], email: unknown): Promise<boolean>;
  cookies(payload: Payload): Cookies;
  login(payload: Payload, data: Data): Promise<{ token: string }>;
  logout(payload: Payload, token: string): Promise<unknown>;
  sessionCookie(cookies: Cookies, token: string): string;
  expiredCookie(cookies: Cookies): string;
  readToken(cookie: string | null): string | null;
  mfa(payload: Payload): Mfa;
  mfaResponse(path: string, data: Data, token: string, mfa: Mfa, cookies: Cookies): Promise<Response>;
  audit(payload: Payload, action: 'http.denial' | 'http.error', outcome: 'denied' | 'error'): Promise<unknown>;
  denied(): Error;
  knownDenial(error: unknown): boolean;
  response(status: number, body: unknown): Response;
};

// Only trusted server adapters supply ports; parsed transport is not authorization.
export async function dispatchNativeHttpCore<Payload, Cookies, Client, Mfa extends Authorization<Client>>(
  request: Request,
  parsed: Parsed,
  options: Options<Client>,
  ports: Ports<Payload, Cookies, Client, Mfa>,
): Promise<Response> {
  if (!parsed.ok) return parsed.response;
  const { path, data, login, content, draft, rights } = parsed;
  const { response } = ports;
  let payload: Payload | undefined;
  let admitted = false;
  try {
    payload = await ports.load();
    admitted = await ports.admit(payload, options.admissionKey, login ? data.email : null);
    if (!admitted) return response(429, { error: 'rate_limited' });
    const cookies = ports.cookies(payload);
    const safe = response(200, login ? { assurance: 'password' } : { signedOut: true });
    let cookie: string;
    if (login) {
      const result = await ports.login(payload, data);
      cookie = ports.sessionCookie(cookies, result.token);
    } else {
      const token = ports.readToken(request.headers.get('cookie'));
      if (!token) throw ports.denied();
      if (path !== '/api/users/logout') {
        const mfa = ports.mfa(payload);
        if (rights) {
          const service = options.mediaRights;
          if (!service) throw new Error('Missing media rights service');
          const result = await mfa.authorize(token, 'admin.access', undefined, (client, actor) =>
            service.run(client, actor, data),
          );
          if (!result) {
            await ports.audit(payload, 'http.denial', 'denied');
            return response(403, { error: 'forbidden' });
          }
          if (result === true) throw new Error('Missing authorized media result');
          return response(result.status, result.body);
        }
        if (draft) {
          const service = options.draftWriter;
          if (!service) throw new Error('Missing draft service');
          const action = data.command === 'create' ? 'draft.create' : 'admin.access';
          const expected = request.headers.get('x-ntc-draft-session');
          let authorizedBinding: string | undefined;
          const result = await mfa.authorize(token, action, undefined, (client, actor, session) => {
            const binding = draftSessionBinding(options.admissionKey, options.scope, actor, session);
            if (expected !== null && !matchesDraftSession(expected, binding)) {
              return { status: 403, body: { error: 'forbidden' } };
            }
            authorizedBinding = binding;
            if (data.command === 'session-check') return { status: 200, body: { binding } };
            return service.run(client, actor, data);
          });
          if (!result) {
            await ports.audit(payload, 'http.denial', 'denied');
            return response(403, { error: 'forbidden' });
          }
          if (result === true) throw new Error('Missing authorized draft result');
          const outgoing = response(result.status, result.body);
          if (result.status >= 200 && result.status < 300 && authorizedBinding) {
            outgoing.headers.set('X-NTC-Draft-Session', authorizedBinding);
          }
          return outgoing;
        }
        if (content) {
          const service = options.contentReader;
          if (!service) throw new Error('Missing content service');
          const result = await mfa.authorize(token, 'admin.access', undefined, (client, actor) =>
            service.read(client, actor, data),
          );
          if (!result) {
            await ports.audit(payload, 'http.denial', 'denied');
            return response(403, { error: 'forbidden' });
          }
          return response(200, result);
        }
        const result = await ports.mfaResponse(path, data, token, mfa, cookies);
        if (result.status === 403) await ports.audit(payload, 'http.denial', 'denied');
        return result;
      }
      await ports.logout(payload, token);
      cookie = ports.expiredCookie(cookies);
    }
    safe.headers.append('Set-Cookie', cookie);
    return safe;
  } catch (error) {
    const knownDenial = ports.knownDenial(error);
    if (admitted && payload !== undefined) {
      try {
        await ports.audit(payload, knownDenial ? 'http.denial' : 'http.error', knownDenial ? 'denied' : 'error');
      } catch {
        return response(500, { error: 'authentication_failed' });
      }
    }
    return response(knownDenial ? 401 : 500, { error: 'authentication_failed' });
  }
}
