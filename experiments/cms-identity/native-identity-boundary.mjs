// Contrato experimental 03B. Não conectar ao painel ou a uma rota pública.
import { nativeRoles as roles, nativeStates as states } from './native-access-policy.mts';
export { permitsNativeAction } from './native-access-policy.mts';

const deny = () => false;

function securityField(name, options) {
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
export function createNativeIdentityBoundary() {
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
