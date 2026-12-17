import { createNativeAdminConfigCore } from './native-admin-config-core.mts';
import { createNativeAdminPresentationAccess } from './native-admin-presentation-access.mts';

type Boundary = Parameters<typeof createNativeAdminConfigCore>[0];
type CoreInputs<B extends Boundary, Db> = Parameters<typeof createNativeAdminConfigCore<B, Db>>;

// Trusted fixture bindings only. Keep the environment guard synchronous.
export function buildNativeAdminPresentation<B extends Boundary, Db, C extends { endpoints: unknown[] }>(
  ports: {
    readEnvironment(): CoreInputs<B, Db>[1];
    integrated(): boolean;
    createBoundary(): B;
    cookiePrefix: string;
    resolveIdentity: Parameters<typeof createNativeAdminPresentationAccess>[0];
    makeDatabase: CoreInputs<B, Db>[4];
    build(input: ReturnType<typeof createNativeAdminConfigCore<B, Db>>): Promise<C>;
  },
): Promise<C> {
  const environment = ports.readEnvironment();
  if (!ports.integrated()) {
    throw new Error('Apresentação de conteúdo exclusiva da fixture integrada.');
  }
  const boundary = ports.createBoundary();
  const access = createNativeAdminPresentationAccess(ports.resolveIdentity);
  return ports.build(createNativeAdminConfigCore(
    boundary,
    environment,
    ports.cookiePrefix,
    access,
    ports.makeDatabase,
  )).then((sanitized) => {
    sanitized.endpoints = [];
    return sanitized;
  });
}
