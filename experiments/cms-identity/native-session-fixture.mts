type SessionFixture = {
  db: { poolOptions?: { connectionString?: unknown; max?: unknown } };
  config: { admin: { disable?: unknown }; graphQL: { disable?: unknown } };
  collections: {
    users?: {
      config: {
        endpoints?: unknown;
        auth?: { verify?: unknown; useSessions?: unknown; removeTokenFromResponses?: unknown };
      };
    };
  };
};

// Internal check only. The caller must obtain the environment evidence from the
// existing fixture guard, never from the HTTP request or session token.
export function requireNativeSessionFixture(
  payload: SessionFixture,
  connectionString: string,
  allowed: boolean,
): void {
  const users = payload.collections.users?.config;
  const max = payload.db.poolOptions?.max;
  if (
    !allowed ||
    payload.db.poolOptions?.connectionString !== connectionString ||
    typeof max !== 'number' ||
    max < 2 ||
    !Number.isInteger(max) ||
    payload.config.admin.disable !== true ||
    payload.config.graphQL.disable !== true ||
    users?.endpoints !== false ||
    !users.auth?.verify ||
    !users.auth?.useSessions ||
    users.auth.removeTokenFromResponses
  ) {
    throw new Error('Sessões experimentais não autorizadas.');
  }
}
