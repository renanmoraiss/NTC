import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint } from './payload-contract.mts';
import {
  buildOwnerAssignmentTemplate,
  createOwnerAssignmentReview,
} from './owner-assignment-review.mjs';

const media = 'media:fixture';
const entry = 'entries:fixture';
const service = 'services:fixture';
function fixture() {
  const operations = [
    [media, 'media', [], null],
    [entry, 'entries', [media], 'entry'],
    [service, 'services', [entry], 'service'],
  ].map(([id, collection, dependencies, lookup]) => ({
    id,
    collection,
    source: id,
    sourceFingerprint: fingerprint(id),
    candidateFingerprint: fingerprint([id]),
    lookup: { field: collection === 'media' ? 'filename' : 'slug', value: lookup },
    fields: { title: 'Not included in preflight' },
    dependencies,
    media: collection === 'media' ? { sha256: 'a'.repeat(64), bytes: 20, mime: 'image/gif' } : null,
    pending: ['owner'],
    blockers: ['not-authorized-for-write'],
    identityStatus: 'pending-review',
    state: 'blocked',
  }));
  const proposals = operations.map((op) => ({
    id: op.id,
    source: op.source,
    sourceFingerprint: op.sourceFingerprint,
    candidateFingerprint: op.candidateFingerprint,
    status: op.identityStatus,
    ...(op.collection === 'media'
      ? {
          kind: 'media',
          proposedFilename: null,
          byteDigest: op.media.sha256,
          bytes: op.media.bytes,
          mime: op.media.mime,
          blockers: ['format-incompatible', 'rights-authorization'],
        }
      : { kind: 'existing-source-slug', proposedSlug: op.lookup.value }),
  }));
  const contractFingerprint = fingerprint('fixture-contract');
  const identities = {
    readyForImport: false,
    summary: { authorized: 0 },
    contractFingerprint,
    proposals,
    proposalFingerprint: fingerprint(proposals),
  };
  const body = {
    schemaVersion: 1,
    readyForImport: false,
    schemaFingerprint: fingerprint('schema'),
    contractFingerprint,
    proposalFingerprint: identities.proposalFingerprint,
    operations,
    unresolved: [{ record: entry }],
    deferred: [{ key: 'archive' }],
    globalBlockers: ['mandatory-ci-pending'],
  };
  return {
    batch: {
      ...body,
      batchFingerprint: fingerprint(body),
      summary: { records: 3, blocked: 3, authorized: 0 },
    },
    identities,
  };
}
const admin = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const ownerA = '00000000-0000-4000-8000-000000000003';
const ownerB = '00000000-0000-4000-8000-000000000004';
const targetFingerprint = fingerprint('registered-synthetic-target');
const denied = { state: 'denied', readyForImport: false, authorized: 0 };
const req = { user: { id: admin, role: 'administrator' } };
function session() {
  return {
    account: { id: admin, role: 'administrator', status: 'active', securityVersion: '1' },
    session: {
      id: sessionId,
      accountId: admin,
      securityVersion: '1',
      assurance: 'mfa',
      revokedAt: null,
      absoluteExpiresAt: Date.now() + 60000,
      idleExpiresAt: Date.now() + 30000,
    },
  };
}
function evidence(accountId) {
  const link = {
    bindingId:
      accountId === ownerA
        ? '00000000-0000-4000-8000-000000000005'
        : '00000000-0000-4000-8000-000000000006',
    bindingVersion: '1',
    targetFingerprint,
    authorityAccountId: accountId,
    payloadUserId: accountId === ownerA ? 7 : 8,
  };
  return {
    forward: [link],
    reverse: [{ ...link }],
    account: { id: accountId, role: 'editor', status: 'active', securityVersion: '1' },
    nativeUser: { id: link.payloadUserId, role: 'editor', status: 'active' },
  };
}
function setup() {
  const source = { ...fixture(), targetFingerprint };
  const template = buildOwnerAssignmentTemplate(source.batch, source.identities);
  const intent = {
    batchFingerprint: template.batchFingerprint,
    preflightFingerprint: template.preflightFingerprint,
    targetFingerprint,
    assignments: template.assignments.map((r, i) => ({
      ...r,
      ownerAccountId: i === 1 ? ownerB : ownerA,
    })),
  };
  const verified = session();
  const evaluate = (overrides = {}) =>
    createOwnerAssignmentReview({
      resolveVerifiedSession: async () => verified,
      loadCurrentReview: async () => source,
      loadOwnerEvidence: async (_req, target, id) => {
        assert.equal(target, targetFingerprint);
        return evidence(id);
      },
      ...overrides,
    })(req, intent);
  return { source, template, intent, verified, evaluate };
}
test('template explicitly leaves every owner and target unassigned without changing preflight', () => {
  const f = fixture();
  const before = structuredClone(f);
  const a = buildOwnerAssignmentTemplate(f.batch, f.identities);
  assert.equal(a.assignments.length, 3);
  assert.ok(a.assignments.every((r) => r.ownerAccountId === null));
  assert.equal(a.targetFingerprint, null);
  assert.equal(a.authorized, 0);
  assert.equal(a.readyForImport, false);
  assert.deepEqual(f, before);
  assert.deepEqual(a, buildOwnerAssignmentTemplate(f.batch, f.identities));
});
test('default dependencies cannot authenticate or authorize', async () => {
  const f = setup();
  assert.deepEqual(await createOwnerAssignmentReview()(req, f.intent), denied);
});
test('verified administrator may propose explicit assignment without returning numeric IDs or session', async () => {
  const f = setup();
  const before = structuredClone(f.intent);
  const a = await f.evaluate();
  assert.equal(a.state, 'owner-assignment-candidate');
  assert.equal(a.authorized, 0);
  assert.equal(a.readyForImport, false);
  assert.deepEqual(
    a.assignments.map(({ id, ownerAccountId }) => ({ id, ownerAccountId })),
    f.intent.assignments.map(({ id, ownerAccountId }) => ({ id, ownerAccountId })),
  );
  assert.ok(a.assignments.every((r) => /^[a-f0-9]{64}$/.test(r.linkEvidenceFingerprint)));
  assert.ok(!JSON.stringify(a).includes('payloadUserId'));
  assert.ok(!JSON.stringify(a).includes(sessionId));
  assert.deepEqual(f.intent, before);
  const { state, assignmentFingerprint, ...body } = a;
  assert.equal(fingerprint(body), assignmentFingerprint);
  f.intent.assignments.reverse();
  assert.deepEqual(await f.evaluate(), a);
});
test('editor, author, suspended, revoked and password-only sessions are refused', async () => {
  for (const alter of [
    (v) => (v.account.role = 'editor'),
    (v) => (v.account.role = 'author'),
    (v) => (v.account.status = 'suspended'),
    (v) => (v.session.revokedAt = Date.now()),
    (v) => (v.session.assurance = 'password'),
    (v) => (v.session.idleExpiresAt = Date.now() - 1),
  ]) {
    const f = setup();
    alter(f.verified);
    assert.deepEqual(await f.evaluate(), denied);
  }
});
test('missing, duplicate, stale, injected or unassigned selections fail closed', async () => {
  for (const alter of [
    (i) => i.assignments.pop(),
    (i) => i.assignments.push(i.assignments[0]),
    (i) => (i.assignments[0].id = 'entries:unknown'),
    (i) => (i.assignments[0].candidateFingerprint = 'b'.repeat(64)),
    (i) => (i.assignments[0].ownerAccountId = null),
    (i) => (i.assignments[0].payloadUserId = 7),
    (i) => (i.readyForImport = true),
    (i) => (i.assignments[0].ownerAccountId = 7),
    (i) => (i.assignments[Symbol('extra')] = 1),
  ]) {
    const f = setup();
    alter(f.intent);
    assert.deepEqual(await f.evaluate(), denied);
  }
});
test('batch, preflight and registered target cannot be swapped', async () => {
  for (const key of ['batchFingerprint', 'preflightFingerprint', 'targetFingerprint']) {
    const f = setup();
    f.intent[key] = 'd'.repeat(64);
    assert.deepEqual(await f.evaluate(), denied);
  }
  const f = setup();
  f.source.batch.operations[0].pending = [];
  assert.deepEqual(await f.evaluate(), denied);
});
test('missing or ambiguous forward/reverse links and wrong target are refused', async () => {
  for (const alter of [
    (e) => (e.forward = []),
    (e) => (e.reverse = []),
    (e) => e.forward.push(e.forward[0]),
    (e) => (e.reverse[0].payloadUserId = 12),
    (e) => (e.forward[0].targetFingerprint = 'f'.repeat(64)),
    (e) => (e.forward[0].authorityAccountId = admin),
    (e) => (e.nativeUser.id = 99),
    (e) => (e.forward[0].bindingVersion = '0'),
  ]) {
    const f = setup();
    assert.deepEqual(
      await f.evaluate({
        loadOwnerEvidence: async (_r, _t, id) => {
          const e = evidence(id);
          alter(e);
          return e;
        },
      }),
      denied,
    );
  }
});
test('inactive accounts, invalid versions, role divergence and inactive native users are refused', async () => {
  for (const alter of [
    (e) => (e.account.status = 'suspended'),
    (e) => (e.account.securityVersion = '9223372036854775808'),
    (e) => (e.account.role = 'unknown'),
    (e) => (e.nativeUser.role = 'author'),
    (e) => (e.nativeUser.status = 'suspended'),
  ]) {
    const f = setup();
    assert.deepEqual(
      await f.evaluate({
        loadOwnerEvidence: async (_r, _t, id) => {
          const e = evidence(id);
          alter(e);
          return e;
        },
      }),
      denied,
    );
  }
});
test('two authority accounts cannot map to the same native ID or binding ID', async () => {
  for (const key of ['payloadUserId', 'bindingId']) {
    const f = setup();
    assert.deepEqual(
      await f.evaluate({
        loadOwnerEvidence: async (_r, _t, id) => {
          const e = evidence(id);
          e.forward[0][key] = evidence(ownerA).forward[0][key];
          e.reverse[0][key] = e.forward[0][key];
          e.nativeUser.id = e.forward[0].payloadUserId;
          return e;
        },
      }),
      denied,
    );
  }
});
test('session replacement, review drift and link changes during evaluation are refused', async () => {
  const f = setup();
  let calls = 0;
  assert.deepEqual(
    await f.evaluate({
      resolveVerifiedSession: async () => {
        calls++;
        return calls === 1
          ? f.verified
          : { ...f.verified, session: { ...f.verified.session, id: ownerB } };
      },
    }),
    denied,
  );
  const g = setup();
  let reads = 0;
  assert.deepEqual(
    await g.evaluate({
      loadCurrentReview: async () => {
        reads++;
        return reads === 1 ? g.source : { ...g.source, targetFingerprint: 'e'.repeat(64) };
      },
    }),
    denied,
  );
  const h = setup();
  let links = 0;
  assert.deepEqual(
    await h.evaluate({
      loadOwnerEvidence: async (_r, _t, id) => {
        const e = evidence(id);
        links++;
        if (links > 2) {
          e.forward[0].bindingVersion = '2';
          e.reverse[0].bindingVersion = '2';
        }
        return e;
      },
    }),
    denied,
  );
});
test('trusted adapter failures deny without returning diagnostic details', async () => {
  for (const key of ['resolveVerifiedSession', 'loadCurrentReview', 'loadOwnerEvidence']) {
    const f = setup();
    assert.deepEqual(
      await f.evaluate({
        [key]: async () => {
          throw new Error('internal diagnostic');
        },
      }),
      denied,
    );
  }
});
