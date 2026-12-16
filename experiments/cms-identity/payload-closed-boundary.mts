import { createPayloadAuthorization } from './payload-authorization.mts';

type Deny = () => false;
type ClosedAccess = Record<'create' | 'read' | 'update' | 'delete' | 'unlock' | 'readVersions', Deny> & {
  admin(args: unknown): Promise<boolean>;
};

export type ClosedPayloadBoundary = {
  admin: { disable: true; user: 'identity-projections' };
  graphQL: { disable: true };
  collections: [{
    slug: 'identity-projections';
    endpoints: false;
    admin: { useAsTitle: 'identityId' };
    auth: {
      disableLocalStrategy: true;
      useAPIKey: false;
      useSessions: false;
      strategies: [{ name: 'ntc-identity-closed'; authenticate(): Promise<{ user: null }> }];
    };
    access: ClosedAccess;
    fields: [{
      name: 'identityId'; type: 'text'; required: true; unique: true;
      access: Record<'create' | 'read' | 'update', Deny>;
    }];
  }];
};

// Configuração experimental fechada; não conectada ao painel 02B.
// Não admite injeção de estratégia ou ativação por variável de ambiente.
export function createClosedPayloadBoundary(): ClosedPayloadBoundary {
  const { adminAccess } = createPayloadAuthorization();
  const deny: Deny = () => false;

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
