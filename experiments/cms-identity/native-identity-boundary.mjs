// Contrato experimental 03B. Não conectar ao painel ou a uma rota pública.
const roles = ['administrator', 'editor', 'author'];
const states = ['active', 'suspended'];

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

function validId(id) {
  return (
    (typeof id === 'string' && id.length > 0 && id.trim() === id) ||
    (Number.isSafeInteger(id) && id > 0)
  );
}

// Matriz alvo, não um autenticador. Recebe somente fatos revalidados pelo servidor.
// Não é usada para conceder acesso na configuração fechada acima.
export function permitsNativeAction(actor, action, resource) {
  if (
    !actor ||
    !validId(actor.id) ||
    !roles.includes(actor.role) ||
    actor.status !== 'active' ||
    actor.assurance !== 'mfa'
  ) {
    return false;
  }

  const administrator = actor.role === 'administrator';
  const reviewer = administrator || actor.role === 'editor';

  switch (action) {
    case 'admin.access':
    case 'draft.create':
    case 'media.ingest':
      return true;
    case 'account.invite':
    case 'account.change-role':
    case 'account.suspend':
    case 'session.revoke-other':
    case 'audit.read':
      return administrator;
    case 'draft.read':
    case 'draft.update':
    case 'draft.submit':
      return validId(resource?.ownerId) && (reviewer || actor.id === resource.ownerId);
    case 'media.decide':
      return reviewer && validId(resource?.ownerId) && actor.id !== resource.ownerId;
    case 'review.decide':
    case 'content.publish':
      return reviewer;
    default:
      return false;
  }
}
