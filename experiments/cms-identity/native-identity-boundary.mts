// Contrato experimental 03B. Não conectar ao painel ou a uma rota pública.
import { nativeRoles as roles, nativeStates as states } from './native-access-policy.mts';
export { permitsNativeAction } from './native-access-policy.mts';

// Shape intentionally limited to the closed native identity configuration.
// Runtime compatibility with Payload is checked by the existing buildConfig
// and persistence proofs; official framework types will be checked separately.
type Deny = () => false;
type ClosedFieldAccess = { create: Deny; update: Deny };
type SecurityField = {
  name: 'role' | 'status';
  type: 'select';
  options: string[];
  required: true;
  saveToJWT: false;
  access: ClosedFieldAccess;
};
type SessionField = {
  name: 'mfa_factor' | 'mfa_seen' | 'binding_probe';
  type: 'text' | 'date';
  hidden: true;
  saveToJWT: false;
  access: ClosedFieldAccess & { read: Deny };
};
type SessionFields = { name: 'sessions'; type: 'array'; fields: SessionField[] };
export type NativeIdentityBoundary = {
  admin: { disable: true; user: 'users' };
  graphQL: { disable: true };
  collections: [{
    slug: 'users';
    endpoints: false;
    admin: { useAsTitle: 'email' };
    auth: {
      disableLocalStrategy: false;
      useAPIKey: false;
      useSessions: true;
      verify: true;
      maxLoginAttempts: number;
      lockTime: number;
      tokenExpiration: number;
    };
    access: Record<'admin' | 'create' | 'read' | 'update' | 'delete' | 'unlock' | 'readVersions', Deny>;
    fields: (SecurityField | SessionFields)[];
  }];
};

const deny = (): false => false;

function securityField(name: SecurityField['name'], options: readonly string[]): SecurityField {
  return {
    name,
    type: 'select',
    options: [...options],
    required: true,
    saveToJWT: false,
    access: { create: deny, update: deny },
  };
}

// Uma única coleção nativa. Nenhum endpoint ou acesso pleno antes da integração.
export function createNativeIdentityBoundary(): NativeIdentityBoundary {
  return {
    admin: { disable: true, user: 'users' },
    graphQL: { disable: true },
    collections: [
      {
        slug: 'users',
        endpoints: false,
        admin: { useAsTitle: 'email' },
        auth: {
          disableLocalStrategy: false,
          useAPIKey: false,
          useSessions: true,
          verify: true,
          maxLoginAttempts: 5,
          lockTime: 15 * 60 * 1000,
          tokenExpiration: 8 * 60 * 60,
        },
        access: {
          admin: deny,
          create: deny,
          read: deny,
          update: deny,
          delete: deny,
          unlock: deny,
          readVersions: deny,
        },
        fields: [securityField('role', roles), securityField('status', states)],
      },
    ],
  };
}
