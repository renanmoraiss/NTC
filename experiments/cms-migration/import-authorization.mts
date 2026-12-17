import { compileInstitutionalBatch } from './institutional-import.mts';
import { createImportReviewAuthorizationCore } from './import-authorization-core.mts';

type BatchInputs = Parameters<typeof compileInstitutionalBatch>;
type CoreDependencies = NonNullable<Parameters<typeof createImportReviewAuthorizationCore>[0]>;
type CurrentReview = {
  contract: BatchInputs[0];
  identities: BatchInputs[1];
  definitions: BatchInputs[2];
};
type Dependencies = Pick<CoreDependencies, 'resolveVerifiedSession'> & {
  loadCurrentReview?(req: unknown): Promise<CurrentReview | null>;
};

// Trusted server adapter. No HTTP entry point, writes or grants.
export function createImportReviewAuthorization({
  resolveVerifiedSession = async () => null,
  loadCurrentReview = async () => null,
}: Dependencies = {}) {
  return createImportReviewAuthorizationCore({
    resolveVerifiedSession,
    loadCompiledReview: async (req) => {
      const current = await loadCurrentReview(req);
      if (!current) return null;
      return compileInstitutionalBatch(current.contract, current.identities, current.definitions);
    },
  });
}
