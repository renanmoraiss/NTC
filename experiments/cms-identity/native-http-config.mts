type Field = {
  name?: unknown;
  hidden?: unknown;
  saveToJWT?: unknown;
  fields?: readonly Field[];
};
type HttpConfig = {
  collections: readonly { slug: string; endpoints?: unknown; fields: readonly Field[] }[];
  auth: { jwtOrder: readonly string[] };
  admin: { disable?: unknown };
  graphQL: { disable?: unknown };
};

// Internal fixture guard; origin alone never grants access to the server.
export function requireNativeHttpEnvironment(origin: string, allowed: boolean): void {
  if (!allowed || !/^http:\/\/127[.]0[.]0[.]1:[0-9]{1,5}$/.test(origin)) {
    throw new Error('Fronteira HTTP experimental não autorizada.');
  }
}

// Check the effective configuration after the framework has sanitized it.
export function requireNativeHttpConfig(config: HttpConfig): void {
  const collection = config.collections.find((item) => item.slug === 'users');
  const sessions = collection?.fields.find((field) => field.name === 'sessions');
  const marker = sessions?.fields?.find((field) => field.name === 'mfa_factor');
  const activity = sessions?.fields?.find((field) => field.name === 'mfa_seen');
  if (
    activity?.hidden !== true ||
    activity.saveToJWT !== false ||
    marker?.hidden !== true ||
    marker.saveToJWT !== false ||
    collection?.endpoints !== false ||
    config.auth.jwtOrder.join(',') !== 'Bearer' ||
    config.admin.disable !== true ||
    config.graphQL.disable !== true
  ) {
    throw new Error('Contrato HTTP nativo incompatível.');
  }
}
