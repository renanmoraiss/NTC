import { createPayloadAuthorization } from '../cms-identity/payload-authorization.mts';
import { fingerprint, isPlainObject } from './canonical-fingerprint.mts';
import { parseImportReviewIntent } from './import-review-intent.mts';

type Row = Record<string, unknown>;
type Actor = {
  accountId: string;
  role: 'editor' | 'administrator';
  securityVersion: string;
  sessionId: string;
};
type Operation = {
  id: string;
  candidateFingerprint: string;
  identityStatus: string;
  dependencies: readonly string[];
  pending: readonly string[];
  blockers: readonly string[];
};
type ReviewBatch = {
  batchFingerprint: string;
  operations: readonly Operation[];
  globalBlockers: readonly string[];
};
type Dependencies = {
  resolveVerifiedSession?(req: Row): Promise<unknown>;
  loadCompiledReview?(req: unknown): Promise<ReviewBatch | null>;
};

const denied = () => ({ state: 'denied' as const, readyForImport: false as const, authorized: 0 as const });

function readActor(verified: unknown): Actor | null {
  if (!isPlainObject(verified) || !isPlainObject(verified.account) || !isPlainObject(verified.session))
    return null;
  const { account, session } = verified;
  if (
    typeof account.id !== 'string' ||
    (account.role !== 'editor' && account.role !== 'administrator') ||
    typeof account.securityVersion !== 'string' ||
    typeof session.id !== 'string'
  )
    return null;
  return {
    accountId: account.id,
    role: account.role,
    securityVersion: account.securityVersion,
    sessionId: session.id,
  };
}

// Trusted server dependencies only. Produces review evidence, never write authority.
export function createImportReviewAuthorizationCore({
  resolveVerifiedSession = async () => null,
  loadCompiledReview = async () => null,
}: Dependencies = {}) {
  return async function evaluate(req: unknown, intent: unknown) {
    try {
      const request = parseImportReviewIntent(intent);
      if (!request) return denied();
      const seen = new Set(request.records.map((record) => record.id));
      async function verifiedActor(): Promise<Actor | null> {
        let verified: unknown;
        const boundary = createPayloadAuthorization({
          resolveVerifiedSession: async (request) => {
            verified = structuredClone(await resolveVerifiedSession(request));
            return verified;
          },
        });
        if (!(await boundary.authorize(req, 'review.decide'))) return null;
        return readActor(verified);
      }
      const first = await verifiedActor();
      if (!first) return denied();
      const batch = await loadCompiledReview(req);
      if (!batch || batch.batchFingerprint !== request.batchFingerprint) return denied();
      const byId = new Map(batch.operations.map((operation) => [operation.id, operation]));
      if (byId.size !== batch.operations.length) return denied();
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
        schemaVersion: 1 as const,
        scope: 'editorial-review-only' as const,
        batchFingerprint: batch.batchFingerprint,
        decision: request.decision,
        reviewer: {
          accountId: second.accountId,
          role: second.role,
          securityVersion: second.securityVersion,
        },
        selected,
        globalBlockers: batch.globalBlockers,
        readyForImport: false as const,
        authorized: 0 as const,
      };
      return {
        state: 'decision-candidate' as const,
        ...candidate,
        decisionFingerprint: fingerprint(candidate),
      };
    } catch {
      return denied();
    }
  };
}
