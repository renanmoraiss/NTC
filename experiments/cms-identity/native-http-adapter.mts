import { dispatchNativeHttpCore, type Authorization } from './native-http-dispatch-core.mts';
import { withValidatedNativeHttpRequest } from './native-http-request.mts';

type RequestOptions = Parameters<typeof withValidatedNativeHttpRequest>[1];
type CoreInputs<P, C, Client, Mfa extends Authorization<Client>> = Parameters<
  typeof dispatchNativeHttpCore<P, C, Client, Mfa>
>;

// The framework supplies the ports only after transport validation succeeds.
export function dispatchValidatedNativeHttp<P, C, Client, Mfa extends Authorization<Client>>(
  request: Request,
  options: RequestOptions & Omit<CoreInputs<P, C, Client, Mfa>[2], 'admissionKey' | 'scope'> & {
    mfaContext: Pick<CoreInputs<P, C, Client, Mfa>[2], 'admissionKey' | 'scope'>;
  },
  createPorts: () => CoreInputs<P, C, Client, Mfa>[3],
): Promise<Response> {
  const { origin, contentReader, draftWriter, mediaRights } = options;
  return withValidatedNativeHttpRequest(
    request,
    { origin, contentReader, draftWriter, mediaRights },
    (parsed) => dispatchNativeHttpCore<P, C, Client, Mfa>(
      request,
      parsed,
      {
        admissionKey: options.mfaContext.admissionKey,
        scope: options.mfaContext.scope,
        contentReader,
        draftWriter,
        mediaRights,
      },
      createPorts(),
    ),
  );
}
