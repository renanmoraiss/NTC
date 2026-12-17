type HeaderReader = Pick<Headers, 'get' | 'has'>;
type PresentationAccess = {
  authenticate(input: { headers: HeaderReader }): Promise<{ user: unknown }>;
  admin(input: { req?: { user?: unknown; headers?: HeaderReader } }): Promise<boolean>;
};
type Collection = {
  slug: string;
  admin?: object;
  auth?: object;
  access?: object;
  endpoints?: unknown;
};
type Boundary = {
  collections: Collection[];
  admin: { disable?: unknown; user?: unknown };
  graphQL?: { disable?: unknown };
};
type Environment = { connectionString: string; origin: string; secret: string };

export function nativeAdminDatabaseOptions(connectionString: string) {
  return {
    pool: {
      connectionString,
      max: 2,
      connectionTimeoutMillis: 5000,
      options: '-c default_transaction_read_only=on',
    },
    push: false as const,
    disableCreateDatabase: true as const,
  };
}

// Presentation only: the native MFA resolver remains the sole authority.
export function createNativeAdminConfigCore<B extends Boundary, Db>(
  boundary: B,
  { connectionString, origin, secret }: Environment,
  cookiePrefix: string,
  presentationAccess: PresentationAccess,
  makeDatabase: (options: ReturnType<typeof nativeAdminDatabaseOptions>) => Db,
) {
  const users = boundary.collections[0];
  if (users?.slug !== 'users' || boundary.collections.filter((item) => item.slug === 'users').length !== 1) {
    throw new Error('Identidade nativa indisponível para apresentação.');
  }
  if (
    boundary.admin.disable !== true ||
    boundary.admin.user !== 'users' ||
    boundary.graphQL?.disable !== true ||
    new Set(boundary.collections.map((item) => item.slug)).size !== boundary.collections.length ||
    boundary.collections.some((item) => item.endpoints !== false || (item !== users && item.auth !== undefined)) ||
    !users.auth ||
    !('verify' in users.auth) || users.auth.verify !== true ||
    !('useSessions' in users.auth) || users.auth.useSessions !== true ||
    !('useAPIKey' in users.auth) || users.auth.useAPIKey !== false
  ) {
    throw new Error('Modelo administrativo não está fechado.');
  }
  const collections = boundary.collections.map((collection) => ({
    ...collection,
    admin: { ...collection.admin, hidden: true as const },
    ...(collection === users
      ? {
          auth: {
            ...users.auth,
            // Keep physical fields, but disable password JWT fallback.
            disableLocalStrategy: { enableFields: true as const },
            strategies: [{ name: 'ntc-native-mfa', authenticate: presentationAccess.authenticate }],
            removeTokenFromResponses: true as const,
          },
          access: { ...users.access, admin: presentationAccess.admin },
        }
      : {}),
  }));
  return {
    ...boundary,
    collections,
    secret,
    serverURL: origin,
    cookiePrefix,
    cors: [origin],
    csrf: [origin],
    telemetry: false as const,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false as const },
    routes: { admin: '/ntc-native-admin' },
    admin: {
      ...boundary.admin,
      disable: false as const,
      autoLogin: false as const,
      autoRefresh: false as const,
      avatar: 'default' as const,
      meta: { titleSuffix: ' | NTC / UNIFEI' },
      importMap: { autoGenerate: false as const },
      components: {
        graphics: { Icon: '/app/ntc-native-admin/branding/Brand.tsx#Icon' },
        views: { dashboard: { Component: '/app/ntc-native-admin/Dashboard.tsx#Dashboard' } },
      },
    },
    db: makeDatabase(nativeAdminDatabaseOptions(connectionString)),
  };
}
