// Only synthetic data. No credentials, database access or institutional source loading.
import assert from 'node:assert/strict';
import { createImportReviewAuthorization } from './import-authorization.mjs';
import { compileInstitutionalBatch } from './institutional-import.mts';
import { fingerprint } from './payload-contract.mts';
import { loadContentCollections } from './payload-contract-schema.mjs';

const definitions = await loadContentCollections();
const proposer = '00000000-0000-4000-8000-000000000011';
const reviewer = '00000000-0000-4000-8000-000000000012';
const records = [
  {
    id: 'categories:ledger-proof',
    source: 'synthetic-ledger-proof',
    candidateFields: { slug: 'ledger-proof', title: 'Synthetic category' },
    relations: [],
    body: null,
    pending: ['owner'],
    blockers: ['not-authorized-for-write'],
    fieldIssues: [],
  },
];
const contract = {
  readyForImport: false,
  summary: { fieldIssues: 0, blocked: records.length },
  schemaFingerprint: fingerprint('synthetic-schema'),
  identityFingerprint: fingerprint('synthetic-identity'),
  contractFingerprint: fingerprint(records),
  records,
  unresolved: [],
  deferred: [],
  globalBlockers: ['mandatory-ci-pending'],
};
const proposals = records.map((r) => ({
  id: r.id,
  source: r.source,
  sourceFingerprint: fingerprint(r.source),
  candidateFingerprint: fingerprint(r),
  status: 'pending-review',
  kind: 'existing-source-slug',
  proposedSlug: r.candidateFields.slug,
}));
const identities = {
  readyForImport: false,
  summary: { authorized: 0 },
  contractFingerprint: contract.contractFingerprint,
  identityFingerprint: contract.identityFingerprint,
  proposals,
  proposalFingerprint: fingerprint(proposals),
};
const batch = compileInstitutionalBatch(contract, identities, definitions);
async function candidate(accountId, decision) {
  const evaluate = createImportReviewAuthorization({
    resolveVerifiedSession: async () => ({
      account: { id: accountId, role: 'editor', status: 'active', securityVersion: '1' },
      session: {
        id: '00000000-0000-4000-8000-000000000013',
        accountId,
        securityVersion: '1',
        assurance: 'mfa',
        revokedAt: null,
        absoluteExpiresAt: Date.now() + 60000,
        idleExpiresAt: Date.now() + 30000,
      },
    }),
    loadCurrentReview: async () => ({ contract, identities, definitions }),
  });
  const result = await evaluate(
    {},
    {
      batchFingerprint: batch.batchFingerprint,
      decision,
      records: batch.operations.map(({ id, candidateFingerprint }) => ({
        id,
        candidateFingerprint,
      })),
    },
  );
  assert.equal(result.state, 'decision-candidate');
  assert.equal(result.authorized, 0);
  assert.equal(result.readyForImport, false);
  const { state, decisionFingerprint, ...body } = result;
  assert.equal(fingerprint(body), decisionFingerprint);
  return result;
}
const approve = await candidate(reviewer, 'approve');
const reject = await candidate(reviewer, 'reject');
const self = await candidate(proposer, 'approve');
assert.notEqual(approve.decisionFingerprint, reject.decisionFingerprint);
console.log(JSON.stringify({ proposer, approve, reject, self }));
