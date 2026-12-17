import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { cookiePrefix } from './native-session-cookie.mts';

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

type Environment = { connectionString: string; origin: string; secret: string };

function databaseOptions(connectionString: string) {
  return {
    pool: { connectionString, max: 4, connectionTimeoutMillis: 5000 },
    push: false as const,
    disableCreateDatabase: true as const,
  };
}

function httpConfigInput<Db>(
  { connectionString, origin, secret }: Environment,
  makeDatabase: (options: ReturnType<typeof databaseOptions>) => Db,
) {
  const boundary = createNativeMfaBoundary();
  const users = boundary.collections[0];
  return {
    ...boundary,
    collections: [{
      ...users,
      endpoints: false as const,
      auth: {
        ...users.auth,
        removeTokenFromResponses: false as const,
        cookies: { sameSite: 'Strict' as const, secure: false as const },
      },
    }],
    secret,
    db: makeDatabase(databaseOptions(connectionString)),
    telemetry: false as const,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false as const },
    serverURL: origin,
    cors: [origin],
    csrf: [origin],
    cookiePrefix,
    // Bearer is reserved for the internal Local API.
    auth: { jwtOrder: ['Bearer' as const] },
  };
}

// Bind only trusted framework functions; no environment or adapter comes from HTTP data.
export function createNativeHttpConfigBuilder<Db, C extends HttpConfig & { endpoints: unknown[] }>(
  ports: {
    readEnvironment(): { connectionString: string };
    allowed(): boolean;
    makeDatabase(options: ReturnType<typeof databaseOptions>): Db;
    build(input: ReturnType<typeof httpConfigInput<Db>>): Promise<C>;
  },
) {
  return async function buildNativeHttpConfig({ origin, secret }: Pick<Environment, 'origin' | 'secret'>): Promise<C> {
    const { connectionString } = ports.readEnvironment();
    requireNativeHttpEnvironment(origin, ports.allowed());
    const config = await ports.build(httpConfigInput({ connectionString, origin, secret }, ports.makeDatabase));
    config.endpoints = [];
    requireNativeHttpConfig(config);
    return config;
  };
}
