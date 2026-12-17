const paths = new Set([
  '/api/users/login',
  '/api/users/logout',
  '/api/ntc/mfa/enroll',
  '/api/ntc/mfa/activate',
  '/api/ntc/mfa/verify',
  '/api/ntc/mfa/recover',
  '/api/ntc/mfa/regenerate',
  '/api/ntc/access',
  '/api/ntc/admin/navigation',
  '/api/ntc/admin/content',
  '/api/ntc/admin/drafts',
  '/api/ntc/admin/media/rights',
  '/api/ntc/audit-access',
  '/api/ntc/sessions/revoke-others',
]);
const codePaths = new Set([
  '/api/ntc/mfa/activate',
  '/api/ntc/mfa/verify',
  '/api/ntc/mfa/recover',
  '/api/ntc/mfa/regenerate',
]);
export function isNativeHttpPath(path: string): boolean {
  return paths.has(path);
}

export function response(status: number, data: unknown): Response {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}

type RequestData = Record<string, unknown>;
type Validator = { validate(data: RequestData): unknown };
type RequestOptions = {
  origin: string;
  contentReader?: Validator;
  draftWriter?: Validator & { maxBodyBytes?: number };
  mediaRights?: Validator;
};
type RequestResult = { ok: false; response: Response } | {
  ok: true; path: string; data: RequestData; login: boolean; content: boolean; draft: boolean; rights: boolean;
};
const maxBody = 4096;
function reject(status: number, error: string): RequestResult {
  return { ok: false, response: response(status, { error }) };
}
function record(value: unknown): value is RequestData {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Validação do transporte antes de carregar Payload ou admitir a requisição.
// Um resultado aceito não autentica nem autoriza a operação.
export async function readNativeHttpRequest(request: Request, { origin, contentReader, draftWriter, mediaRights }: RequestOptions): Promise<RequestResult> {
  const url = new URL(request.url);
  if (
    url.origin !== origin ||
    request.headers.get('host') !== new URL(origin).host ||
    request.headers.get('origin') !== origin ||
    request.headers.has('forwarded') ||
    request.headers.has('x-forwarded-host') ||
    request.headers.has('x-forwarded-proto') ||
    request.headers.has('authorization') ||
    request.headers.has('x-http-method-override') ||
    request.headers.has('x-payload-http-method-override') ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  ) return reject(403, 'forbidden');
  if (request.method !== 'POST' || url.search || !isNativeHttpPath(url.pathname)) return reject(404, 'not_found');
  if (request.headers.get('content-type') !== 'application/json') return reject(415, 'unsupported_media_type');

  const path = url.pathname;
  const draft = path === '/api/ntc/admin/drafts';
  const limit = draft && draftWriter ? draftWriter.maxBodyBytes ?? maxBody : maxBody;
  let data: unknown;
  try {
    const text = await request.text();
    const bytes = Buffer.byteLength(text);
    if (bytes > limit) return reject(413, 'too_large');
    data = JSON.parse(text);
    if (bytes > maxBody && (!draft || !record(data) || (data.command !== 'create' && data.command !== 'update')))
      return reject(413, 'too_large');
  } catch {
    return reject(400, 'invalid_request');
  }
  if (!record(data)) return reject(400, 'invalid_request');
  const login = path === '/api/users/login';
  const content = path === '/api/ntc/admin/content';
  if (content && !contentReader) return reject(404, 'not_found');
  if (draft && !draftWriter) return reject(404, 'not_found');
  const rights = path === '/api/ntc/admin/media/rights';
  if (rights && !mediaRights) return reject(404, 'not_found');
  const code = codePaths.has(path);
  if (
    (login && (Object.keys(data).sort().join(',') !== 'email,password' ||
      typeof data.email !== 'string' || data.email.length > 254 ||
      typeof data.password !== 'string' || data.password.length > 256)) ||
    (code && (Object.keys(data).join(',') !== 'code' || typeof data.code !== 'string' || data.code.length > 32)) ||
    (content && !contentReader?.validate(data)) ||
    (draft && !draftWriter?.validate(data)) ||
    (rights && !mediaRights?.validate(data)) ||
    (!login && !code && !content && !draft && !rights && Object.keys(data).length !== 0)
  ) return reject(400, 'invalid_request');
  return { ok: true, path, data, login, content, draft, rights };
}

// Defer all authentication and framework bindings until transport validation succeeds.
export async function withValidatedNativeHttpRequest(
  request: Request,
  options: RequestOptions,
  dispatch: (parsed: Extract<RequestResult, { ok: true }>) => Promise<Response>,
): Promise<Response> {
  const parsed = await readNativeHttpRequest(request, options);
  if (!parsed.ok) return parsed.response;
  return dispatch(parsed);
}
