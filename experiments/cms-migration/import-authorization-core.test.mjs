import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { createImportReviewAuthorizationCore } from './import-authorization-core.mts';

const accountId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const req = { user: { role: 'administrator' } };
const deny = { state: 'denied', readyForImport: false, authorized: 0 };
function fixture() {
  const session = {
    account: { id: accountId, role: 'editor', status: 'active', securityVersion: '1' },
    session: {
      id: sessionId,
      accountId,
      securityVersion: '1',
      assurance: 'mfa',
      revokedAt: null,
      absoluteExpiresAt: Date.now() + 60000,
      idleExpiresAt: Date.now() + 30000,
    },
  };
  const operations = [
    { id: 'categories:fixture', candidateFingerprint: 'b'.repeat(64), dependencies: [] },
    { id: 'entries:fixture', candidateFingerprint: 'c'.repeat(64), dependencies: ['categories:fixture'] },
  ].map((operation) => ({
    ...operation,
    identityStatus: 'pending-review',
    pending: ['owner'],
    blockers: ['not-authorized-for-write'],
  }));
  const batch = { batchFingerprint: 'a'.repeat(64), operations, globalBlockers: ['mandatory-ci-pending'] };
  const intent = {
    batchFingerprint: batch.batchFingerprint,
    decision: 'approve',
    records: operations.map(({ id, candidateFingerprint }) => ({ id, candidateFingerprint })).reverse(),
  };
  const calls = [];
  const run = () =>
    createImportReviewAuthorizationCore({
      resolveVerifiedSession: async () => { calls.push('session'); return session; },
      loadCompiledReview: async () => { calls.push('batch'); return batch; },
    })(req, intent);
  return { session, batch, intent, calls, run };
}

test('canonical decision preserves blockers and never authorizes a write', async () => {
  const f = fixture();
  const before = structuredClone({ batch: f.batch, intent: f.intent });
  const result = await f.run();
  assert.equal(result.state, 'decision-candidate');
  assert.deepEqual(result.selected.map((item) => item.id), f.batch.operations.map((item) => item.id));
  assert.deepEqual(result.globalBlockers, f.batch.globalBlockers);
  assert.equal(result.authorized, 0);
  assert.equal(result.readyForImport, false);
  const { state, decisionFingerprint, ...candidate } = result;
  assert.equal(decisionFingerprint, fingerprint(candidate));
  assert.ok(!JSON.stringify(result).includes(sessionId));
  assert.deepEqual(f.calls, ['session', 'batch', 'session']);
  assert.deepEqual({ batch: f.batch, intent: f.intent }, before);
});

test('missing session, forged role and invalid intent fail before batch loading', async () => {
  assert.deepEqual(await createImportReviewAuthorizationCore()(req, fixture().intent), deny);
  const f = fixture();
  f.session.account.role = 'author';
  assert.deepEqual(await f.run(), deny);
  assert.deepEqual(f.calls, ['session']);
  const g = fixture();
  g.intent.authorized = 1;
  assert.deepEqual(await g.run(), deny);
  assert.deepEqual(g.calls, []);
});

test('selection, dependency and stale review failures deny', async () => {
  for (const mutate of [
    (f) => { f.intent.records[0].candidateFingerprint = 'd'.repeat(64); },
    (f) => { f.intent.records.pop(); },
    (f) => { f.batch.operations[0].identityStatus = 'conflict-review'; },
    (f) => { f.batch.operations.push(f.batch.operations[0]); },
    (f) => { f.batch.batchFingerprint = 'e'.repeat(64); },
  ]) {
    const f = fixture();
    mutate(f);
    assert.deepEqual(await f.run(), deny);
  }
  const f = fixture();
  f.intent.records.pop();
  f.intent.decision = 'reject';
  assert.equal((await f.run()).state, 'decision-candidate');
});

test('revocation, role changes and service failures deny during revalidation', async () => {
  for (const mutate of [
    (f) => { f.session.session.revokedAt = Date.now(); },
    (f) => { f.session.account.role = 'administrator'; },
    (f) => { f.session.session.id = '00000000-0000-4000-8000-000000000003'; },
  ]) {
    const f = fixture();
    const run = createImportReviewAuthorizationCore({
      resolveVerifiedSession: async () => f.session,
      loadCompiledReview: async () => { mutate(f); return f.batch; },
    });
    assert.deepEqual(await run(req, f.intent), deny);
  }
  const f = fixture();
  const run = createImportReviewAuthorizationCore({
    resolveVerifiedSession: async () => f.session,
    loadCompiledReview: async () => { throw new Error('internal error'); },
  });
  assert.deepEqual(await run(req, f.intent), deny);
});
