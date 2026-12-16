import { createPayloadAuthorization } from './payload-authorization.mts';

// Configuração experimental fechada; não conectada ao painel 02B.
// Não admite injeção de estratégia ou ativação por variável de ambiente.
export function createClosedPayloadBoundary() {
  const { adminAccess } = createPayloadAuthorization();
  const deny = () => false;

  return {
    admin: { disable: true, user: 'identity-projections' },
    graphQL: { disable: true },
    collections: [
      {
        slug: 'identity-projections',
        endpoints: false,
        admin: { useAsTitle: 'identityId' },
        auth: {
          disableLocalStrategy: true,
          useAPIKey: false,
          useSessions: false,
          strategies: [
            {
              name: 'ntc-identity-closed',
              authenticate: async () => ({ user: null }),
            },
          ],
        },
        access: {
          admin: adminAccess,
          create: deny,
          read: deny,
          update: deny,
          delete: deny,
          unlock: deny,
          readVersions: deny,
        },
        fields: [
          {
            name: 'identityId',
            type: 'text',
            required: true,
            unique: true,
            access: { create: deny, read: deny, update: deny },
          },
        ],
      },
    ],
  };
}
