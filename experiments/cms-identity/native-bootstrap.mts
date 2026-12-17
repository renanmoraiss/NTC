import {
  createBootstrapPorts,
  readBootstrapInput,
  requireBootstrapConfig,
  runBootstrapCore,
} from './native-bootstrap-core.mts';

export { BootstrapClosed } from './native-bootstrap-core.mts';

type Request = { transactionID?: unknown };
type CoreInputs<H extends object, S, R extends Request> = Parameters<
  typeof createBootstrapPorts<H, S, R>
>;
type Payload<H extends object, S, R extends Request> = {
  db: CoreInputs<H, S, R>[0] & {
    poolOptions?: { connectionString?: unknown };
    pool: {
      query(sql: string, values: [number, string]): ReturnType<CoreInputs<H, S, R>[4]>;
    };
  };
  config: { admin: { disable?: unknown }; graphQL: { disable?: unknown } };
  collections: {
    users?: {
      config: { endpoints?: unknown; auth?: { verify?: unknown; useSessions?: unknown } };
    };
  };
};
type CreateOptions<R> = {
  collection: 'users';
  data: { email: string; password: string; role: 'administrator'; status: 'active' };
  overrideAccess: true;
  disableVerificationEmail: true;
  req: R;
};

// Trusted experimental framework binding, never constructed from an HTTP request.
export function createNativeBootstrapAdapter<H extends object, S, R extends Request>(ports: {
  readEnvironment(): { connectionString: string };
  allowed(): boolean;
  statements(): CoreInputs<H, S, R>[1];
  createRequest(payload: Payload<H, S, R>, id: Parameters<CoreInputs<H, S, R>[2]>[0]): Promise<R>;
  createUser(payload: Payload<H, S, R>, options: CreateOptions<R>): Promise<{ id: unknown }>;
}) {
  return async function bootstrapNativeAdministrator(payload: Payload<H, S, R>, input: unknown) {
    const { connectionString } = ports.readEnvironment();
    if (!ports.allowed()) throw new Error('Bootstrap experimental não autorizado.');
    const credentials = readBootstrapInput(input);
    const db = payload.db;
    const users = payload.collections.users?.config;
    requireBootstrapConfig(
      {
        connectionString: db.poolOptions?.connectionString,
        adminDisabled: payload.config.admin.disable,
        graphQLDisabled: payload.config.graphQL.disable,
        endpoints: users?.endpoints,
        verify: users?.auth?.verify,
        useSessions: users?.auth?.useSessions,
      },
      connectionString,
    );
    return runBootstrapCore(
      credentials,
      createBootstrapPorts(
        db,
        ports.statements(),
        (id) => ports.createRequest(payload, id),
        (req, data) =>
          ports.createUser(payload, {
            collection: 'users',
            data: { ...data, role: 'administrator', status: 'active' },
            overrideAccess: true,
            disableVerificationEmail: true,
            req,
          }),
        (administratorID, email) =>
          db.pool.query(
            'SELECT b.administrator_id FROM public.ntc_identity_bootstrap b ' +
              'JOIN public.users u ON u.id = b.administrator_id ' +
              'WHERE b.singleton = 1 AND b.consumed AND u.id = $1 AND u.email = $2 ' +
              "AND u.role = 'administrator' AND u.status = 'active' AND u._verified IS FALSE",
            [administratorID, email],
          ),
      ),
    );
  };
}
