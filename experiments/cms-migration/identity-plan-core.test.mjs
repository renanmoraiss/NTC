import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIdentityPlanCore } from './identity-plan-core.mts';
import { buildIdentityPlan, reviewIdentityGraph } from './identity-plan.mjs';
import * as typed from './identity-plan.mts';

const filename = 'web/public/images/fixture.png';
const fixture = () => ({
  infrastructure: { labs: [], common: [], software: [] },
  specialized: {
    pages: [
      { slug: 'quem-somos', directory: { formerGroups: [{ id: 'former', members: [{ source: 'nodes/1', name: 'Former' }] }] } },
      { slug: 'parceiros', groups: [{ key: 'institutional', records: [{ source: 'nodes/partner', label: 'Partner', logo: { src: '/images/fixture.png' } }] }] },
      { slug: 'publicacoes', groups: [{ year: 2020, records: [{ number: 1, source: 'nodes/publication', title: 'Publication', authors: [{ name: 'Author' }], citationSource: 'Citation' }] }] },
      { slug: 'projetos', cards: [{ sourceRoot: 'nodes/project' }] },
    ],
  },
  mediaAudit: {
    integrityPassed: true,
    readyForImport: false,
    files: [{ filename, integrityPassed: true, sha256: 'a'.repeat(64), mime: 'image/png', cmsCompatible: true }],
  },
  posts: { posts: [] },
  currentTeam: [{ slug: 'current', name: 'Current', photo: '/images/fixture.png' }],
  reportPhotoPath: () => null,
});
const baseline = () => ({ records: [], issues: [], deferred: [] });
const build = (input) => buildIdentityPlanCore(input, baseline);

test('builds blocked logical identities and preserves historical metadata', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const result = build(input);
  assert.equal(result.readyForImport, false);
  assert.equal(result.summary.records, 6);
  assert.equal(result.summary.blocked, 6);
  assert.equal(result.summary.errors, 0);
  assert.equal(result.summary.relations, 2);
  assert.equal(result.summary.collections.people, 2);
  assert.equal(result.records.find((item) => item.collection === 'media').data.rights, 'unverified');
  assert.deepEqual(result.records.find((item) => item.key === 'current').relations, [{ field: 'portrait', collection: 'media', key: filename }]);
  assert.ok(result.records.every((item) => item.blockers.includes('owner-not-resolved')));
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(build(input), result);
});

test('rejects invalid media evidence before loading the baseline', () => {
  const input = fixture();
  input.mediaAudit.integrityPassed = false;
  assert.throws(() => buildIdentityPlanCore(input, () => { throw new Error('baseline invoked'); }), /Media integrity evidence required/);
  const duplicate = fixture();
  duplicate.mediaAudit.files.push(duplicate.mediaAudit.files[0]);
  assert.throws(() => build(duplicate), /Invalid or duplicate audited media/);
});

test('unresolved media stays blocked and overlapping identities fail', () => {
  const input = fixture();
  input.currentTeam[0].photo = '/images/missing.png';
  const result = build(input);
  assert.equal(result.summary.unresolved, 1);
  assert.equal(result.records.find((item) => item.key === 'current').relations.length, 0);
  assert.ok(result.records.find((item) => item.key === 'current').blockers.includes('unresolved-media-reference'));
  const overlap = fixture();
  overlap.specialized.pages[0].directory.formerGroups[0].members[0].key = 'current';
  assert.throws(() => build(overlap), /Invalid or overlapping former identity/);
});

test('missing or duplicate specialized evidence cannot produce a plan', () => {
  const input = fixture();
  input.specialized.pages.pop();
  assert.throws(() => build(input), /Missing or duplicate specialized page/);
  const duplicate = fixture();
  duplicate.specialized.pages.push(duplicate.specialized.pages[0]);
  assert.throws(() => build(duplicate), /Missing or duplicate specialized page/);
});

test('unrecognized posts remain blocked without requiring a body projection', () => {
  const input = fixture();
  input.posts.posts.push({ slug: 'fixture-post', status: 'unrecognized' });
  const record = {
    collection: 'entries', key: 'fixture-post', source: 'catalog/pages/0',
    data: { title: 'Fixture' }, relations: [], blockers: [],
  };
  const result = buildIdentityPlanCore(input, () => ({ ...baseline(), records: [record] }));
  assert.ok(result.records.find((item) => item.key === 'fixture-post').blockers.includes('unrecognized-post'));
  assert.equal(result.readyForImport, false);
  assert.equal(result.summary.blocked, result.summary.records);
});

test('legacy identity plan facade retains both typed exports', () => {
  assert.equal(buildIdentityPlan, typed.buildIdentityPlan);
  assert.equal(reviewIdentityGraph, typed.reviewIdentityGraph);
});
