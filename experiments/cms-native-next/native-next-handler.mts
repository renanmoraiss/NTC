import {
  buildNativeHttpConfig,
  dispatchNativeHttp,
  isNativeHttpPath,
} from './native-http-boundary.mjs';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';

import { readNativeContent, validContentRead } from './native-content-read.mts';
import { runDraftCommand, validDraftCommand } from './native-drafts.mts';
import { DRAFT_REQUEST_MAX_BYTES } from './native-draft-structure-contract.mts';
import { dispatchPrivateUpload, privateUploadPath } from './native-media-upload.mjs';
import { runMediaRights, validMediaRights } from './native-media-rights.mts';
import { prepareNativeNextRequest, rejectNext } from './native-next-request.mts';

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
const mfaContext = readNativeNextMfaContext();
let config: ReturnType<typeof buildNativeHttpConfig> | undefined;

export async function nativeNextHandler(request: Request): Promise<Response> {
  const prepared = await prepareNativeNextRequest(request, {
    origin, isNativeHttpPath, privateUploadPath,
    draftMaxBytes: draftWriter?.maxBodyBytes,
  });
  if (!prepared.ok) return prepared.response;
  if (prepared.upload) {
    config ??= buildNativeHttpConfig({ origin, secret });
    return dispatchPrivateUpload(prepared.request, { config, cacheKey: 'ntc-native-next', mfaContext });
  }
  try {
    config ??= buildNativeHttpConfig({ origin, secret });
    return await dispatchNativeHttp(prepared.request, {
      origin, config, cacheKey: 'ntc-native-next', mfaContext,
      contentReader, draftWriter, mediaRights,
    });
  } catch {
    return rejectNext(500, 'internal_error');
  }
}
