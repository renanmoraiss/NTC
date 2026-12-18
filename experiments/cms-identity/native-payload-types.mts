// Compile-only proof. Resolved from the real, lockfile-installed Payload
// package in the prepared foundation. No database, secrets or side effects.
import type { buildConfig, CollectionConfig } from 'payload';
import type { createAdminContentBoundary } from './admin-content-boundary.mts';
import type { withAdminCollectionPresentation } from './collection-presentation.mts';
import type { createContentBoundary, createContentCollections } from './content-model.mts';
import type { createNativeIdentityBoundary } from './native-identity-boundary.mts';
import type { createNativeMfaProbeBoundary } from './native-mfa-binding-boundary.mts';
import type { createNativeMfaBoundary } from './native-mfa-boundary.mts';

type Assert<T extends true> = T;
type IsAny<T> = 0 extends (1 & T) ? true : false;
type IsNever<T> = [T] extends [never] ? true : false;
type Not<T extends boolean> = T extends true ? false : true;
type Assignable<Source, Target> = [Source] extends [Target] ? true : false;
// Keep compiler diagnostics specific to the incompatible property, in addition
// to the boolean proofs below.
type RequireAssignable<Target, Source extends Target> = Source;

type ConfigInput = Parameters<typeof buildConfig>[0];
type IdentityInput = Pick<ConfigInput, 'admin' | 'graphQL' | 'collections'>;
type Identity = ReturnType<typeof createNativeIdentityBoundary>;
type Mfa = ReturnType<typeof createNativeMfaBoundary>;
type MfaProbe = ReturnType<typeof createNativeMfaProbeBoundary>;
type ContentBoundary = ReturnType<typeof createContentBoundary>;
type ContentCollection = ReturnType<typeof createContentCollections>[number];
type AdminContent = ReturnType<typeof createAdminContentBoundary>;
type OfficialAuth = Extract<NonNullable<CollectionConfig['auth']>, object>;
type PresentedCollection = ReturnType<typeof withAdminCollectionPresentation<CollectionConfig>>;
type PresentedIdentity = ReturnType<
  typeof withAdminCollectionPresentation<Identity['collections'][number]>
>;
export type PayloadAssignmentDiagnostics = [
  RequireAssignable<OfficialAuth, Identity['collections'][number]['auth']>,
  RequireAssignable<CollectionConfig, Identity['collections'][number]>,
  RequireAssignable<CollectionConfig, Mfa['collections'][number]>,
  RequireAssignable<IdentityInput, Identity>,
  RequireAssignable<IdentityInput, Mfa>,
  RequireAssignable<IdentityInput, MfaProbe>,
  RequireAssignable<CollectionConfig, PresentedCollection>,
  RequireAssignable<CollectionConfig, PresentedIdentity>,
  RequireAssignable<IdentityInput, ContentBoundary>,
  RequireAssignable<CollectionConfig, ContentCollection>,
  RequireAssignable<Pick<ConfigInput, keyof AdminContent>, AdminContent>,
];

// The returned configurations themselves must be assignable to the official
// input; no casts, stubs, augmented declarations or intermediate adapters.
export type PayloadIdentityProof = [
  Assert<Not<IsAny<ConfigInput>>>,
  Assert<Not<IsAny<CollectionConfig>>>,
  Assert<Not<IsAny<NonNullable<ConfigInput['collections']>[number]>>>,
  Assert<Not<IsAny<CollectionConfig['fields'][number]>>>,
  Assert<Not<IsNever<ConfigInput>>>,
  Assert<Not<IsNever<CollectionConfig>>>,
  Assert<Not<IsAny<Identity>>>,
  Assert<Not<IsAny<Mfa>>>,
  Assert<Not<IsAny<MfaProbe>>>,
  Assert<Not<IsAny<PresentedCollection>>>,
  Assert<Not<IsAny<PresentedIdentity>>>,
  Assert<Not<IsAny<ContentBoundary>>>,
  Assert<Not<IsAny<ContentCollection>>>,
  Assert<Not<IsAny<ContentCollection['fields'][number]>>>,
  Assert<Not<IsAny<AdminContent>>>,
  Assert<Assignable<Identity, IdentityInput>>,
  Assert<Assignable<Mfa, IdentityInput>>,
  Assert<Assignable<Identity['collections'][number], CollectionConfig>>,
  Assert<Assignable<Mfa['collections'][number], CollectionConfig>>,
  Assert<Assignable<Mfa['collections'][number]['fields'][number], CollectionConfig['fields'][number]>>,
];

// Negative controls verify that the official types actually reject invalid
// field types and an invalid collection configuration.
type InvalidField = { name: 'fixture'; type: 'ntc-invalid-field-type' };
type InvalidCollection = Omit<Identity['collections'][number], 'fields'> & { fields: InvalidField[] };
export type PayloadNegativeProof = [
  Assert<Not<Assignable<{ disableLocalStrategy: false }, OfficialAuth>>>,
  Assert<Not<Assignable<InvalidField, CollectionConfig['fields'][number]>>>,
  Assert<Not<Assignable<InvalidCollection, CollectionConfig>>>,
  Assert<Not<Assignable<{ admin: { disable: 'yes' } }, Pick<ConfigInput, 'admin'>>>>,
];
