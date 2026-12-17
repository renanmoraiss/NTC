import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createImportReviewAuthorization } from './import-authorization.mjs';
import { createImportReviewAuthorization as typedAuthorization } from './import-authorization.mts';
import { fingerprint } from './payload-contract.mjs';
import { compileInstitutionalBatch } from './institutional-import.mjs';
import { loadContentCollections } from './payload-contract-schema.mjs';

const definitions = await loadContentCollections();
const accountId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const req = { user: { role: 'administrator' }, context: { verified: true } };
const cat = 'categories:fixture';
const entry = 'entries:fixture';
function session(role = 'editor') {
  return {
    account: { id: accountId, role, status: 'active', securityVersion: '1' },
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
}
function fixture() {
  const records = [
    {
      id: entry,
      source: entry,
      candidateFields: { slug: 'fixture', title: 'Entry', kind: 'post' },
      relations: [{ field: 'categories', collection: 'categories', key: 'fixture' }],
      body: null,
      pending: ['owner'],
      blockers: ['not-authorized-for-write'],
      fieldIssues: [],
    },
    {
      id: cat,
      source: cat,
      candidateFields: { slug: 'fixture', title: 'Category' },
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
    schemaFingerprint: fingerprint('schema'),
    identityFingerprint: fingerprint('identity'),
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
  const current = { contract, identities, definitions };
  const batch = compileInstitutionalBatch(contract, identities, definitions);
  return {
    current,
    intent: {
      batchFingerprint: batch.batchFingerprint,
      decision: 'approve',
      records: batch.operations.map(({ id, candidateFingerprint }) => ({
        id,
        candidateFingerprint,
      })),
    },
  };
}
const deny = { state: 'denied', readyForImport: false, authorized: 0 };
const evaluate = (f, resolver = async () => session(), loader = async () => f.current) =>
  createImportReviewAuthorization({ resolveVerifiedSession: resolver, loadCurrentReview: loader })(
    req,
    f.intent,
  );

test('missing trusted session and review source default to denial', async () => {
  const f = fixture();
  assert.deepEqual(await createImportReviewAuthorization()(req, f.intent), deny);
  assert.deepEqual(
    await createImportReviewAuthorization({ resolveVerifiedSession: async () => session() })(
      req,
      f.intent,
    ),
    deny,
  );
});
test('editor and administrator may prepare only a non-executable decision', async () => {
  for (const role of ['editor', 'administrator']) {
    const f = fixture();
    const before = structuredClone(f.intent);
    const r = await evaluate(f, async () => session(role));
    assert.equal(r.state, 'decision-candidate');
    assert.equal(r.decision, 'approve');
    assert.equal(r.reviewer.role, role);
    assert.equal(r.authorized, 0);
    assert.equal(r.readyForImport, false);
    assert.deepEqual(r.globalBlockers, ['mandatory-ci-pending']);
    assert.ok(
      r.selected.every(
        (x) => x.pending.includes('owner') && x.blockers.includes('not-authorized-for-write'),
      ),
    );
    assert.deepEqual(f.intent, before);
    const { state, decisionFingerprint, ...candidate } = r;
    assert.equal(fingerprint(candidate), decisionFingerprint);
    assert.ok(!JSON.stringify(r).includes(sessionId));
  }
});
test('author and forged request identity cannot approve', async () => {
  assert.deepEqual(await evaluate(fixture(), async () => session('author')), deny);
  assert.deepEqual(await evaluate(fixture(), async () => null), deny);
});
test('invalid sessions and missing MFA cannot approve', async () => {
  for (const alter of [
    (v) => (v.account.status = 'suspended'),
    (v) => (v.session.assurance = 'password'),
    (v) => (v.session.revokedAt = Date.now()),
    (v) => (v.session.idleExpiresAt = Date.now() - 1),
    (v) => (v.session.securityVersion = '2'),
    (v) => (v.session.accountId = sessionId),
  ]) {
    const v = session();
    alter(v);
    assert.deepEqual(await evaluate(fixture(), async () => v), deny);
  }
});
test('session is rechecked after loading the current review', async () => {
  let calls = 0;
  const v = session();
  const f = fixture();
  assert.deepEqual(
    await evaluate(
      f,
      async () => {
        calls++;
        return v;
      },
      async () => {
        v.session.revokedAt = Date.now();
        return f.current;
      },
    ),
    deny,
  );
  assert.equal(calls, 2);
});
test('account, session or role replacement between checks is denied', async () => {
  for (const alter of [
    (v) => (v.session.id = '00000000-0000-4000-8000-000000000003'),
    (v) => (v.account.role = 'administrator'),
    (v) => {
      v.account.securityVersion = '2';
      v.session.securityVersion = '2';
    },
  ]) {
    const f = fixture();
    const v = session();
    assert.deepEqual(
      await evaluate(
        f,
        async () => v,
        async () => {
          alter(v);
          return f.current;
        },
      ),
      deny,
    );
  }
});
test('old batch or changed candidate fingerprint is denied', async () => {
  const f = fixture();
  f.intent.batchFingerprint = 'a'.repeat(64);
  assert.deepEqual(await evaluate(f), deny);
  const g = fixture();
  g.intent.records[0].candidateFingerprint = 'b'.repeat(64);
  assert.deepEqual(await evaluate(g), deny);
});
test('source mutation without recompiling the contract fails closed', async () => {
  const f = fixture();
  f.current.contract.records[0].candidateFields.title = 'Changed';
  assert.deepEqual(await evaluate(f), deny);
});
test('approval requires all selected dependencies while rejection may be partial', async () => {
  const f = fixture();
  f.intent.records = f.intent.records.filter((r) => r.id === entry);
  assert.deepEqual(await evaluate(f), deny);
  f.intent.decision = 'reject';
  const r = await evaluate(f);
  assert.equal(r.state, 'decision-candidate');
  assert.equal(r.decision, 'reject');
  assert.equal(r.selected.length, 1);
  assert.equal(r.authorized, 0);
});
test('duplicate, unknown and injected fields are refused', async () => {
  for (const alter of [
    (f) => f.intent.records.push(f.intent.records[0]),
    (f) => (f.intent.records[0].id = 'categories:unknown'),
    (f) => (f.intent.authorized = 1),
    (f) => (f.intent.records[0].owner = 1),
    (f) => (f.intent.decision = 'publish'),
    (f) => (f.intent.records = []),
  ]) {
    const f = fixture();
    alter(f);
    assert.deepEqual(await evaluate(f), deny);
  }
});
test('canonical ordering and stable fingerprints do not depend on selection order', async () => {
  const f = fixture();
  const v = session();
  const first = await evaluate(f, async () => v);
  f.intent.records.reverse();
  assert.deepEqual(await evaluate(f, async () => v), first);
  assert.deepEqual(
    first.selected.map((x) => x.id),
    [cat, entry],
  );
});
test('dependency errors are denied without leaking internal details', async () => {
  const f = fixture();
  assert.deepEqual(
    await evaluate(f, async () => {
      throw new Error('internal session error');
    }),
    deny,
  );
  assert.deepEqual(
    await evaluate(
      f,
      async () => session(),
      async () => {
        throw new Error('internal review error');
      },
    ),
    deny,
  );
});

test('legacy facade preserves typed authorization and default denial', async () => {
  assert.equal(createImportReviewAuthorization, typedAuthorization);
  assert.deepEqual(await typedAuthorization()(req, fixture().intent), deny);
});
