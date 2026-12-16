import { createNativeIdentityBoundary, type NativeIdentityBoundary } from './native-identity-boundary.mts';

const deny = (): false => false;

export function createNativeMfaBoundary(): NativeIdentityBoundary {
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
