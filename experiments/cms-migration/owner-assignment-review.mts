import { createPayloadAuthorization } from '../cms-identity/payload-authorization.mts';
import { buildImportPreflight } from './import-preflight.mts';
import { fingerprint, isPlainObject } from './canonical-fingerprint.mts';

type Row = Record<string, unknown>;
type Batch = Parameters<typeof buildImportPreflight>[0];
type Identities = Parameters<typeof buildImportPreflight>[1];
type Assignment = { id: string; candidateFingerprint: string; ownerAccountId: string };
type CurrentReview = { batch: Batch; identities: Identities; targetFingerprint: string };
type Dependencies = {
  resolveVerifiedSession?(req: Row): Promise<unknown>;
  loadCurrentReview?(req: unknown): Promise<CurrentReview | null>;
  loadOwnerEvidence?(req: unknown, target: string, accountId: string): Promise<unknown>;
};

const sha = (v: unknown): v is string =>
  typeof v === 'string' && v.length === 64 && /^[a-f0-9]{64}$/.test(v);
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length === 36 &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const version = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[1-9][0-9]{0,18}$/.test(v) &&
  BigInt(v) <= 9223372036854775807n &&
  BigInt(v).toString() === v;
const numericId = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const roles = new Set(['administrator', 'editor', 'author']);
const deny = () => ({ state: 'denied' as const, readyForImport: false as const, authorized: 0 as const });
function requireCondition(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid owner review evidence');
}
function exact<K extends string>(v: unknown, keys: readonly K[]): v is Record<K, unknown> {
  return (
    v !== null &&
    typeof v === 'object' &&
    Object.getPrototypeOf(v) === Object.prototype &&
    Reflect.ownKeys(v).length === keys.length &&
    keys.every((k) => {
      const d = Object.getOwnPropertyDescriptor(v, k);
      return d && Object.hasOwn(d, 'value');
    })
  );
}
function dense(v: unknown, limit = 1000): v is unknown[] {
  if (
    !Array.isArray(v) ||
    Object.getPrototypeOf(v) !== Array.prototype ||
    v.length > limit ||
    Reflect.ownKeys(v).length !== v.length + 1
  )
    return false;
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d || !Object.hasOwn(d, 'value')) return false;
  }
  return true;
}

// An unfilled review worksheet. Ownership is not historical authorship, and no default account is chosen.
export function buildOwnerAssignmentTemplate(batch: Batch, identities: Identities) {
  const preflight = buildImportPreflight(batch, identities);
  const assignments = preflight.records
    .filter((row) => row.directReasons.includes('pending:owner'))
    .map((row) => ({
      id: row.id,
      candidateFingerprint: row.candidateFingerprint,
      ownerAccountId: null,
    }));
  requireCondition(assignments.length > 0 && assignments.length <= 1000);
  return {
    schemaVersion: 1 as const,
    scope: 'owner-assignment-review-only' as const,
    state: 'unassigned-template' as const,
    batchFingerprint: preflight.batchFingerprint,
    preflightFingerprint: preflight.preflightFingerprint,
    targetFingerprint: null,
    assignments,
    readyForImport: false as const,
    authorized: 0 as const,
  };
}

// Only projections from independently queried trusted server storage; this is not a link registry.
// Numeric IDs are meaningful only inside the exact registered target database generation.
function verifyLink(e: unknown, accountId: string, targetFingerprint: string) {
  requireCondition(exact(e, ['forward', 'reverse', 'account', 'nativeUser']));
  requireCondition(
    dense(e.forward, 1) && e.forward.length === 1 && dense(e.reverse, 1) && e.reverse.length === 1,
  );
  const linkKeys = [
    'bindingId',
    'bindingVersion',
    'targetFingerprint',
    'authorityAccountId',
    'payloadUserId',
  ] as const;
  const link = e.forward[0];
  const reverse = e.reverse[0];
  requireCondition(exact(link, linkKeys) && exact(reverse, linkKeys));
  requireCondition(
    uuid(link.bindingId) &&
      version(link.bindingVersion) &&
      link.targetFingerprint === targetFingerprint &&
      link.authorityAccountId === accountId &&
      numericId(link.payloadUserId),
  );
  requireCondition(fingerprint(link) === fingerprint(reverse));
  const { account, nativeUser } = e;
  requireCondition(
    exact(account, ['id', 'role', 'status', 'securityVersion']) &&
      exact(nativeUser, ['id', 'role', 'status']),
  );
  requireCondition(
    account.id === accountId &&
      account.status === 'active' &&
      typeof account.role === 'string' &&
      roles.has(account.role) &&
      version(account.securityVersion),
  );
  requireCondition(
    nativeUser.id === link.payloadUserId &&
      nativeUser.status === 'active' &&
      nativeUser.role === account.role,
  );
  return {
    accountId,
    payloadUserId: link.payloadUserId,
    bindingId: link.bindingId,
    evidenceFingerprint: fingerprint({
      domain: 'ntc-owner-link-review-v1',
      link,
      account,
      nativeUser,
    }),
  };
}

// Review candidate only. Trusted server adapters must authenticate sessions, select the current target,
// and acquire complete forward/reverse evidence. No caller-supplied link, native ID or session is accepted.
export function createOwnerAssignmentReview({
  resolveVerifiedSession = async () => null,
  loadCurrentReview = async () => null,
  loadOwnerEvidence = async () => null,
}: Dependencies = {}) {
  return async function evaluate(req: unknown, intent: unknown) {
    try {
      requireCondition(
        exact(intent, [
          'batchFingerprint',
          'preflightFingerprint',
          'targetFingerprint',
          'assignments',
        ]),
      );
      requireCondition(
        sha(intent.batchFingerprint) &&
          sha(intent.preflightFingerprint) &&
          sha(intent.targetFingerprint) &&
          dense(intent.assignments) &&
          intent.assignments.length > 0,
      );
      const assignments = new Map<string, Assignment>();
      for (const row of intent.assignments) {
        requireCondition(
          exact(row, ['id', 'candidateFingerprint', 'ownerAccountId']) &&
            typeof row.id === 'string' &&
            row.id.length > 0 &&
            row.id.length <= 600 &&
            sha(row.candidateFingerprint) &&
            uuid(row.ownerAccountId) &&
            !assignments.has(row.id),
        );
        assignments.set(row.id, {
          id: row.id,
          candidateFingerprint: row.candidateFingerprint,
          ownerAccountId: row.ownerAccountId,
        });
      }
      const request = {
        batchFingerprint: intent.batchFingerprint,
        preflightFingerprint: intent.preflightFingerprint,
        targetFingerprint: intent.targetFingerprint,
      };
      async function actor() {
        let verified: unknown;
        const boundary = createPayloadAuthorization({
          resolveVerifiedSession: async (r) => {
            verified = structuredClone(await resolveVerifiedSession(r));
            return verified;
          },
        });
        requireCondition(await boundary.authorize(req, 'admin.access'));
        requireCondition(
          isPlainObject(verified) &&
            isPlainObject(verified.account) &&
            isPlainObject(verified.session) &&
            verified.account.role === 'administrator' &&
            uuid(verified.account.id) &&
            version(verified.account.securityVersion) &&
            uuid(verified.session.id),
        );
        return {
          accountId: verified.account.id,
          securityVersion: verified.account.securityVersion,
          sessionId: verified.session.id,
        };
      }
      async function current() {
        const source = await loadCurrentReview(req);
        requireCondition(source && source.targetFingerprint === request.targetFingerprint);
        const template = buildOwnerAssignmentTemplate(source.batch, source.identities);
        requireCondition(
          template.batchFingerprint === request.batchFingerprint &&
            template.preflightFingerprint === request.preflightFingerprint,
        );
        requireCondition(template.assignments.length === assignments.size);
        for (const row of template.assignments)
          requireCondition(
            assignments.get(row.id)?.candidateFingerprint === row.candidateFingerprint,
          );
        return template;
      }
      async function links() {
        const out = new Map<string, ReturnType<typeof verifyLink>>();
        const physical = new Set<number>();
        const bindingIds = new Set<string>();
        for (const accountId of [
          ...new Set([...assignments.values()].map((r) => r.ownerAccountId)),
        ].sort()) {
          const link = verifyLink(
            await loadOwnerEvidence(req, request.targetFingerprint, accountId),
            accountId,
            request.targetFingerprint,
          );
          requireCondition(!physical.has(link.payloadUserId) && !bindingIds.has(link.bindingId));
          physical.add(link.payloadUserId);
          bindingIds.add(link.bindingId);
          out.set(accountId, link);
        }
        return out;
      }
      const first = await actor();
      const template = await current();
      const evidence = await links();
      await current();
      const latest = await links();
      const second = await actor();
      requireCondition(
        fingerprint(first) === fingerprint(second) &&
          fingerprint([...evidence]) === fingerprint([...latest]),
      );
      const body = {
        schemaVersion: 1 as const,
        scope: 'owner-assignment-review-only' as const,
        ...request,
        reviewer: { accountId: second.accountId, securityVersion: second.securityVersion },
        assignments: template.assignments.map((row) => {
          const assignment = assignments.get(row.id);
          requireCondition(assignment);
          const link = latest.get(assignment.ownerAccountId);
          requireCondition(link);
          return { ...assignment, linkEvidenceFingerprint: link.evidenceFingerprint };
        }),
        readyForImport: false as const,
        authorized: 0 as const,
      };
      return {
        state: 'owner-assignment-candidate' as const,
        ...body,
        assignmentFingerprint: fingerprint(body),
      };
    } catch {
      return deny();
    }
  };
}
