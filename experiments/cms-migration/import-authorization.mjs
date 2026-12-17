import { compileInstitutionalBatch } from './institutional-import.mjs';
import { createImportReviewAuthorizationCore } from './import-authorization-core.mts';

// Trusted server adapter. No HTTP entry point, writes or grants.
export function createImportReviewAuthorization({
  resolveVerifiedSession = async () => null,
  loadCurrentReview = async () => null,
} = {}) {
  return createImportReviewAuthorizationCore({
    resolveVerifiedSession,
    loadCompiledReview: async (req) => {
      const current = await loadCurrentReview(req);
      if (!current) return null;
      return compileInstitutionalBatch(current.contract, current.identities, current.definitions);
    },
  });
}
