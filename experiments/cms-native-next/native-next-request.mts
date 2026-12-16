export type NextTransportOptions = {
  origin: string;
  isNativeHttpPath(path: string): boolean;
  privateUploadPath: string;
  draftMaxBytes?: number;
};
export type NextTransportResult = { ok: false; response: Response } | { ok: true; upload: boolean; request: Request };

export function rejectNext(status: number, error: string): Response {
  return Response.json({ error }, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}
const reject = (status: number, error: string): NextTransportResult => ({ ok: false, response: rejectNext(status, error) });

// Transport validation only: acceptance never authenticates a session.
export async function prepareNativeNextRequest(request: Request, options: NextTransportOptions): Promise<NextTransportResult> {
  const { origin, isNativeHttpPath, privateUploadPath, draftMaxBytes } = options;
  const host = new URL(origin).host;
  const headers = new Headers(request.headers);
  if (
    headers.get('host') !== host || headers.get('origin') !== origin ||
    headers.has('forwarded') || headers.has('authorization') ||
    headers.has('x-http-method-override') || headers.has('x-payload-http-method-override') ||
    headers.get('sec-fetch-site') === 'cross-site'
  ) return reject(403, 'forbidden');
  for (const [name, expected] of [['x-forwarded-host', host], ['x-forwarded-proto', 'http'], ['x-forwarded-port', '3201']] as const) {
    if (headers.has(name) && headers.get(name) !== expected) return reject(403, 'forbidden');
    headers.delete(name);
  }
  const url = new URL(request.url);
  const upload = url.pathname === privateUploadPath;
  if (request.method !== 'POST' || url.search || (!upload && !isNativeHttpPath(url.pathname))) return reject(404, 'not_found');
  // Upload retains the original stream and its independent admission/body limits.
  if (upload) {
    return { ok: true, upload: true, request };
  }
  if (headers.get('content-type') !== 'application/json') return reject(415, 'unsupported_media_type');
  const limit = url.pathname === '/api/ntc/admin/drafts' ? draftMaxBytes ?? 4096 : 4096;
  const length = headers.get('content-length') ?? '';
  if (!/^\d{1,5}$/.test(length) || Number(length) > limit || headers.has('transfer-encoding')) return reject(413, 'too_large');
  const reader = request.body?.getReader();
  if (!reader) return reject(400, 'invalid_request');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return reject(413, 'too_large');
      }
      chunks.push(Buffer.from(value));
    }
  } catch {
    return reject(400, 'invalid_request');
  } finally {
    reader.releaseLock();
  }
  if (size !== Number(length)) return reject(400, 'invalid_request');
  try {
    return { ok: true, upload: false, request: new Request(origin + url.pathname, { method: 'POST', headers, body: Buffer.concat(chunks) }) };
  } catch {
    return reject(500, 'internal_error');
  }
}
