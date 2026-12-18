import { getPayload } from 'payload';
import type { Payload } from 'payload';
import { admitNativeHttp } from './native-admission.mts';
import { createNativeMfaService } from './native-mfa-service.mts';
import { readSessionCookie } from './native-session-cookie.mts';
import { SessionDenied } from './native-session-transactions.mts';
import { auditSecurity } from './native-security-events.mts';
import { ingestPrivateMedia } from './native-private-media.mts';
import type { readNativeNextMfaContext } from './native-next-environment.mts';

type UploadOptions = {
  config: Parameters<typeof getPayload>[0]['config'];
  cacheKey: string;
  mfaContext: ReturnType<typeof readNativeNextMfaContext>;
};
type UploadRejection =
  | 'not_found'
  | 'unsupported_media_type'
  | 'too_large'
  | 'invalid_media'
  | 'rate_limited'
  | 'forbidden'
  | 'authentication_failed';
type IngestionResponse = Exclude<Awaited<ReturnType<typeof ingestPrivateMedia>>, false>;

export const privateUploadPath = '/api/ntc/admin/media/upload';
const maxBytes = 5 * 1024 * 1024;
let activeUploads = 0;

function response(
  status: number,
  data: IngestionResponse['body'] | { error: UploadRejection },
): Response {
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

function reject(status: number, error: UploadRejection): Response {
  return response(status, { error });
}

function label(headers: Headers, name: string, max: number): string | null {
  const encoded = headers.get(name);
  if (!encoded || encoded.length > max * 9) return null;
  try {
    const value = decodeURIComponent(encoded);
    if (
      encodeURIComponent(value) !== encoded ||
      value.length > max ||
      value.trim() !== value ||
      /[\x00-\x1f\x7f]/.test(value)
    ) {
      return null;
    }
    return value || null;
  } catch {
    return null;
  }
}

async function readBoundedBody(request: Request, length: number): Promise<Buffer | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bytes = Buffer.alloc(length);
  let offset = 0;
  const deadline = new Promise<never>((_, rejectDeadline) => {
    timer = setTimeout(() => rejectDeadline(new Error('Prazo de leitura excedido.')), 10000);
  });
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      if (offset + value.byteLength > length) return null;
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    return offset === length ? bytes : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    // Não aguardar cancelamento de stream remoto. A solicitação não é reutilizada.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Chamada somente após as verificações de origem, host, método e caminho do Next.
export async function dispatchPrivateUpload(
  request: Request,
  { config, cacheKey, mfaContext }: UploadOptions,
): Promise<Response> {
  if (process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1') return reject(404, 'not_found');
  if (request.headers.get('content-type') !== 'application/octet-stream') {
    return reject(415, 'unsupported_media_type');
  }
  const length = request.headers.get('content-length') ?? '';
  if (
    !/^[1-9][0-9]{0,6}$/.test(length) ||
    Number(length) > maxBytes ||
    request.headers.has('transfer-encoding')
  ) {
    return reject(413, 'too_large');
  }
  if (request.headers.has('content-encoding')) return reject(415, 'unsupported_media_type');
  const title = label(request.headers, 'x-ntc-media-title', 300);
  const alt = label(request.headers, 'x-ntc-media-alt', 500);
  if (!title || !alt) return reject(400, 'invalid_media');
  if (activeUploads >= 2) return reject(429, 'rate_limited');
  activeUploads += 1;
  let payload: Payload | undefined;
  let admitted = false;
  try {
    payload = await getPayload({ config, key: cacheKey });
    admitted = await admitNativeHttp(payload, mfaContext.admissionKey);
    if (!admitted) return reject(429, 'rate_limited');
    const token = readSessionCookie(request.headers.get('cookie'));
    if (!token) throw new SessionDenied();
    const mfa = createNativeMfaService(payload, mfaContext);
    if (!(await mfa.authorize(token, 'media.ingest'))) {
      await auditSecurity(payload.db.pool, 'http.denial', 'denied');
      return reject(403, 'forbidden');
    }
    // Nenhum lock da sessão fica aberto durante a transferência.
    const bytes = await readBoundedBody(request, Number(length));
    if (!bytes || request.signal.aborted) return reject(400, 'invalid_media');
    const result = await mfa.authorize(token, 'media.ingest', undefined, (client, actor) =>
      ingestPrivateMedia(client, actor, { title, alt, bytes }),
    );
    if (!result) {
      await auditSecurity(payload.db.pool, 'http.denial', 'denied');
      return reject(403, 'forbidden');
    }
    return response(result.status, result.body);
  } catch (error) {
    const denied = error instanceof SessionDenied;
    if (admitted && payload) {
      try {
        const action = denied ? 'http.denial' : 'http.error';
        await auditSecurity(payload.db.pool, action, denied ? 'denied' : 'error');
      } catch {
        return reject(500, 'authentication_failed');
      }
    }
    return reject(denied ? 401 : 500, 'authentication_failed');
  } finally {
    activeUploads -= 1;
  }
}
