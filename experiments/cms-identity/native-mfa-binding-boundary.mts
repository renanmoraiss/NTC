import { createNativeIdentityBoundary } from './native-identity-boundary.mts';
import type { NativeIdentityBoundary } from './native-identity-boundary.mts';

const deny = (): false => false;

// Somente marcador sintético; nunca representa uma confirmação MFA.
export function createNativeMfaProbeBoundary(): NativeIdentityBoundary {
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
