import { createPayloadAuthorization } from '../cms-identity/payload-authorization.mts';
import { buildImportPreflight } from './import-preflight.mjs';
import { fingerprint } from './payload-contract.mjs';

const sha = (v) => typeof v === 'string' && v.length === 64 && /^[a-f0-9]{64}$/.test(v);
const uuid = (v) =>
  typeof v === 'string' &&
  v.length === 36 &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const version = (v) =>
  typeof v === 'string' &&
  /^[1-9][0-9]{0,18}$/.test(v) &&
  BigInt(v) <= 9223372036854775807n &&
  BigInt(v).toString() === v;
const numericId = (v) => Number.isSafeInteger(v) && v > 0;
const roles = new Set(['administrator', 'editor', 'author']);
const deny = () => ({ state: 'denied', readyForImport: false, authorized: 0 });
function requireCondition(condition) {
  if (!condition) throw new Error('Invalid owner review evidence');
}
function exact(v, keys) {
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
function dense(v, limit = 1000) {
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
export function buildOwnerAssignmentTemplate(batch, identities) {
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
    schemaVersion: 1,
    scope: 'owner-assignment-review-only',
    state: 'unassigned-template',
    batchFingerprint: preflight.batchFingerprint,
    preflightFingerprint: preflight.preflightFingerprint,
    targetFingerprint: null,
    assignments,
    readyForImport: false,
    authorized: 0,
  };
}

// Only projections from independently queried trusted server storage; this is not a link registry.
// Numeric IDs are meaningful only inside the exact registered target database generation.
function verifyLink(e, accountId, targetFingerprint) {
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
  ];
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
} = {}) {
  return async function evaluate(req, intent) {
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
      const assignments = new Map();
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
        assignments.set(row.id, { ...row });
      }
      const request = {
        batchFingerprint: intent.batchFingerprint,
        preflightFingerprint: intent.preflightFingerprint,
        targetFingerprint: intent.targetFingerprint,
      };
      async function actor() {
        let verified;
        const boundary = createPayloadAuthorization({
          resolveVerifiedSession: async (r) => {
            verified = structuredClone(await resolveVerifiedSession(r));
            return verified;
          },
        });
        requireCondition(await boundary.authorize(req, 'admin.access'));
        requireCondition(verified.account.role === 'administrator');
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
        const out = new Map();
        const physical = new Set();
        const bindingIds = new Set();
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
        schemaVersion: 1,
        scope: 'owner-assignment-review-only',
        ...request,
        reviewer: { accountId: second.accountId, securityVersion: second.securityVersion },
        assignments: template.assignments.map((row) => {
          const assignment = assignments.get(row.id);
          return {
            ...assignment,
            linkEvidenceFingerprint: latest.get(assignment.ownerAccountId).evidenceFingerprint,
          };
        }),
        readyForImport: false,
        authorized: 0,
      };
      return {
        state: 'owner-assignment-candidate',
        ...body,
        assignmentFingerprint: fingerprint(body),
      };
    } catch {
      return deny();
    }
  };
}
