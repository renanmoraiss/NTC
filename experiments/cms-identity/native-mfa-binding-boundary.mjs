import { createNativeIdentityBoundary } from './native-identity-boundary.mts';

const deny = () => false;

// Somente marcador sintético; nunca representa uma confirmação MFA.
export function createNativeMfaProbeBoundary() {
  const boundary = createNativeIdentityBoundary();
  boundary.collections[0].fields.push({
    name: 'sessions',
    type: 'array',
    fields: [
      {
        name: 'binding_probe',
        type: 'text',
        hidden: true,
        saveToJWT: false,
        access: { read: deny, create: deny, update: deny },
      },
    ],
  });
  return boundary;
}
