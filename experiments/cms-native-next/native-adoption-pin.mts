import { validReferenceId } from './native-draft-structure-contract.mts';

// A pin identifies reviewed evidence; it is never an authorization token.
export const ADOPTION_EVIDENCE_PROFILE = 'ntc-adoption-jsonb-v1';
export type AdoptionEvidencePin = {
  id: number;
  revision: number;
  profile: typeof ADOPTION_EVIDENCE_PROFILE;
  digest: string;
};

// Read data descriptors, not getters, and snapshot only validated values.
export function parseAdoptionEvidencePin(value: unknown): AdoptionEvidencePin | null {
  if (value === null || typeof value !== 'object' ||
      Object.getPrototypeOf(value) !== Object.prototype || Reflect.ownKeys(value).length !== 4)
    return null;
  const data = (key: string): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value')
      ? descriptor.value : undefined;
  };
  const id = data('id');
  const revision = data('revision');
  const profile = data('profile');
  const digest = data('digest');
  if (!validReferenceId(id) || !validReferenceId(revision) || profile !== ADOPTION_EVIDENCE_PROFILE ||
      typeof digest !== 'string' || digest.length !== 64 || !/^[a-f0-9]{64}$/.test(digest)) return null;
  return { id, revision, profile, digest };
}
