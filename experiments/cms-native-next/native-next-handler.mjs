import {
  buildNativeHttpConfig,
  dispatchNativeHttp,
  isNativeHttpPath,
} from './native-http-boundary.mjs';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mjs';

import { readNativeContent, validContentRead } from './native-content-read.mts';
import { runDraftCommand, validDraftCommand } from './native-drafts.mjs';
import { DRAFT_REQUEST_MAX_BYTES } from './native-draft-structure-contract.mts';
import { dispatchPrivateUpload, privateUploadPath } from './native-media-upload.mjs';
import { runMediaRights, validMediaRights } from './native-media-rights.mjs';

const { origin, secret } = readNativeNextEnvironment();
const contentReader =
  process.env.NTC_CMS_INTEGRATED_FIXTURE === '1'
    ? { validate: validContentRead, read: readNativeContent }
    : undefined;
const draftWriter =
  process.env.NTC_CMS_INTEGRATED_FIXTURE === '1'
    ? { validate: validDraftCommand, run: runDraftCommand, maxBodyBytes: DRAFT_REQUEST_MAX_BYTES }
    : undefined;
const mediaRights =
  process.env.NTC_CMS_INTEGRATED_FIXTURE === '1'
    ? { validate: validMediaRights, run: runMediaRights }
    : undefined;
const host = new URL(origin).host;
const mfaContext = readNativeNextMfaContext();
let config;

function reject(status, error) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
      },
    },
  );
}

export async function nativeNextHandler(request) {
  const headers = new Headers(request.headers);
  // Next adiciona forwarded headers ao Request. Aceitar somente valores locais
  // esperados, nunca utilizá-los para decidir identidade ou origem autorizada.
  if (
    headers.get('host') !== host ||
    headers.get('origin') !== origin ||
    headers.has('forwarded') ||
    headers.has('authorization') ||
    headers.has('x-http-method-override') ||
    headers.has('x-payload-http-method-override') ||
    headers.get('sec-fetch-site') === 'cross-site'
  ) {
    return reject(403, 'forbidden');
  }
  for (const [name, expected] of [
    ['x-forwarded-host', host],
    ['x-forwarded-proto', 'http'],
    ['x-forwarded-port', '3201'],
  ]) {
    if (headers.has(name) && headers.get(name) !== expected) {
      return reject(403, 'forbidden');
    }
    headers.delete(name);
  }

  const url = new URL(request.url);
  const upload = url.pathname === privateUploadPath;
  if (request.method !== 'POST' || url.search || (!upload && !isNativeHttpPath(url.pathname))) {
    return reject(404, 'not_found');
  }
  if (upload) {
    config ??= buildNativeHttpConfig({ origin, secret });
    return dispatchPrivateUpload(request, { config, cacheKey: 'ntc-native-next', mfaContext });
  }
  if (headers.get('content-type') !== 'application/json') {
    return reject(415, 'unsupported_media_type');
  }
  const limit = url.pathname === '/api/ntc/admin/drafts' && draftWriter ? DRAFT_REQUEST_MAX_BYTES : 4096;
  const length = headers.get('content-length') ?? '';
  if (!/^\d{1,5}$/.test(length) || Number(length) > limit || headers.has('transfer-encoding')) {
    return reject(413, 'too_large');
  }
  const reader = request.body?.getReader();
  if (!reader) return reject(400, 'invalid_request');
  const chunks = [];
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
    config ??= buildNativeHttpConfig({ origin, secret });
    return await dispatchNativeHttp(
      new Request(origin + url.pathname, {
        method: 'POST',
        headers,
        body: Buffer.concat(chunks),
      }),
      {
        origin,
        config,
        cacheKey: 'ntc-native-next',
        mfaContext,
        contentReader,
        draftWriter,
        mediaRights,
      },
    );
  } catch {
    return reject(500, 'internal_error');
  }
}
