import { createPayloadAuthorization } from '../cms-identity/payload-authorization.mts';
import { compileInstitutionalBatch } from './institutional-import.mjs';
import { fingerprint } from './payload-contract.mjs';

import { parseImportReviewIntent } from './import-review-intent.mts';

const denied = () => ({ state: 'denied', readyForImport: false, authorized: 0 });

// Internal review-only service. The two dependencies must be provided by trusted server code.
// No session resolver, no review source, no permission. No HTTP entry point, writes or grants.
export function createImportReviewAuthorization({
  resolveVerifiedSession = async () => null,
  loadCurrentReview = async () => null,
} = {}) {
  return async function evaluate(req, intent) {
    try {
      const request = parseImportReviewIntent(intent);
      if (!request) return denied();
      const seen = new Set(request.records.map((record) => record.id));
      async function verifiedActor() {
        let verified;
        const boundary = createPayloadAuthorization({
          resolveVerifiedSession: async (request) => {
            verified = structuredClone(await resolveVerifiedSession(request));
            return verified;
          },
        });
        if (!(await boundary.authorize(req, 'review.decide'))) return null;
        return {
          accountId: verified.account.id,
          role: verified.account.role,
          securityVersion: verified.account.securityVersion,
          sessionId: verified.session.id,
        };
      }
      const first = await verifiedActor();
      if (!first) return denied();
      const current = await loadCurrentReview(req);
      if (!current) return denied();
      const batch = compileInstitutionalBatch(
        current.contract,
        current.identities,
        current.definitions,
      );
      if (batch.batchFingerprint !== request.batchFingerprint) return denied();
      const byId = new Map(batch.operations.map((operation) => [operation.id, operation]));
      for (const record of request.records) {
        const operation = byId.get(record.id);
        if (!operation || operation.candidateFingerprint !== record.candidateFingerprint)
          return denied();
        if (
          request.decision === 'approve' &&
          (operation.identityStatus !== 'pending-review' ||
            operation.dependencies.some((id) => !seen.has(id)))
        )
          return denied();
      }
      const second = await verifiedActor();
      if (!second || fingerprint(first) !== fingerprint(second)) return denied();
      // Record order is canonical batch order, not request order. Preserve all pending work.
      const selected = batch.operations
        .filter((operation) => seen.has(operation.id))
        .map((operation) => ({
          id: operation.id,
          candidateFingerprint: operation.candidateFingerprint,
          pending: operation.pending,
          blockers: operation.blockers,
        }));
      const candidate = {
        schemaVersion: 1,
        scope: 'editorial-review-only',
        batchFingerprint: batch.batchFingerprint,
        decision: request.decision,
        reviewer: {
          accountId: second.accountId,
          role: second.role,
          securityVersion: second.securityVersion,
        },
        selected,
        globalBlockers: batch.globalBlockers,
        readyForImport: false,
        authorized: 0,
      };
      return {
        state: 'decision-candidate',
        ...candidate,
        decisionFingerprint: fingerprint(candidate),
      };
    } catch {
      return denied();
    }
  };
}
