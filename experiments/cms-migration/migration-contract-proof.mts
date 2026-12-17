import type { reviewBody } from './payload-contract-validation.mts';
import type { compileInstitutionalBatch } from './institutional-import.mts';
import type { buildImportPreflight } from './import-preflight.mts';
import type { proposePersistentIdentities } from './persistent-identities.mts';
import type { prepareReviewedBatch } from './native-import-validation.mts';

type RequireAssignable<Target, Source extends Target> = Source;
type RequireFalse<Value extends false> = Value;
type Assignable<Source, Target> = [Source] extends [Target] ? true : false;
type ReviewRecord = Parameters<typeof compileInstitutionalBatch>[0]['records'][number];
type Proposals = ReturnType<typeof proposePersistentIdentities>;

// Verify the actual producer/consumer signatures, not duplicated fixtures.
export type MigrationContractProof = [
  RequireAssignable<NonNullable<ReviewRecord['body']>, ReturnType<typeof reviewBody>>,
  RequireAssignable<Parameters<typeof compileInstitutionalBatch>[1], Proposals>,
  RequireAssignable<Parameters<typeof buildImportPreflight>[0], ReturnType<typeof compileInstitutionalBatch>>,
  RequireAssignable<Parameters<typeof buildImportPreflight>[1], Proposals>,
  RequireFalse<Assignable<ReturnType<typeof compileInstitutionalBatch>['operations'], Parameters<typeof prepareReviewedBatch>[1]>>,
];
