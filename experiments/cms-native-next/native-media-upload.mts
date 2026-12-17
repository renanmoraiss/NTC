import { runPrivateUpload, type UploadDependencies } from './native-media-upload-core.mts';
import { createNativeUploadAuthority, type UploadInput } from './native-media-upload-authority.mts';

export { privateUploadPath } from './native-media-upload-core.mts';

type MfaAuthority<Client, Actor> = {
  authorize(
    token: string,
    action: 'media.ingest',
    resource?: undefined,
    work?: (client: Client, actor: Actor) => Promise<unknown>,
  ): Promise<unknown>;
};
type Options<Config, Context> = { config: Config; cacheKey: string; mfaContext: Context };

// Trusted server bindings only; the transfer never holds the authorization lock.
export function createNativeMediaUploadAdapter<
  Payload extends object,
  Config,
  Context extends { admissionKey: unknown },
  Client,
  Actor,
>(ports: {
  enabled(): boolean;
  load(input: { config: Config; key: string }): Promise<Payload>;
  admit(payload: Payload, key: Context['admissionKey']): Promise<boolean>;
  readToken: UploadDependencies<Payload>['readToken'];
  SessionDenied: UploadDependencies<Payload>['SessionDenied'];
  createMfa(payload: Payload, context: Context): MfaAuthority<Client, Actor>;
  ingest(client: Client, actor: Actor, input: UploadInput): Promise<unknown>;
  audit: UploadDependencies<Payload>['audit'];
}) {
  return async function dispatchPrivateUpload(
    request: Request,
    { config, cacheKey, mfaContext }: Options<Config, Context>,
  ): Promise<Response> {
    return runPrivateUpload(request, {
      enabled: ports.enabled(),
      load: () => ports.load({ config, key: cacheKey }),
      admit: (payload) => ports.admit(payload, mfaContext.admissionKey),
      readToken: ports.readToken,
      SessionDenied: ports.SessionDenied,
      authority(payload) {
        const mfa = ports.createMfa(payload, mfaContext);
        return createNativeUploadAuthority({
          check: (token) => mfa.authorize(token, 'media.ingest'),
          store: (token, input) =>
            mfa.authorize(token, 'media.ingest', undefined, (client, actor) =>
              ports.ingest(client, actor, input),
            ),
        });
      },
      audit: ports.audit,
    });
  };
}
