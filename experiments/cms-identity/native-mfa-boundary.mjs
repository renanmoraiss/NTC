import { createNativeIdentityBoundary } from './native-identity-boundary.mjs';

const deny = () => false;

export function createNativeMfaBoundary() {
  const boundary = createNativeIdentityBoundary();
  boundary.collections[0].fields.push({
    name: 'sessions',
    type: 'array',
    fields: [
      {
        name: 'mfa_factor',
        type: 'text',
        hidden: true,
        saveToJWT: false,
        access: { read: deny, create: deny, update: deny },
      },
      {
        name: 'mfa_seen',
        type: 'date',
        hidden: true,
        saveToJWT: false,
        access: { read: deny, create: deny, update: deny },
      },
    ],
  });
  return boundary;
}
