import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPayloadContract, fingerprint, reviewBody } from './payload-contract.mjs';
import { loadContentCollections } from './payload-contract-schema.mjs';

const schema = await loadContentCollections();
const body = schema
  .find((item) => item.slug === 'entries')
  .fields.find((item) => item.name === 'body');
const fixture = (collection, key, data, identityStatus = 'stable-source', relations = []) => ({
  collection,
  key,
  source: 'fixture',
  data,
  identityStatus,
  relations,
  blockers: ['owner-not-resolved'],
});
const plan = (records) => ({
  readyForImport: false,
  summary: { errors: 0 },
  records,
  unresolved: [],
  deferred: [],
  globalBlockers: ['mandatory-ci-pending'],
});
const empty = { pages: [] };
const noPosts = { posts: [] };
const mediaPath = 'web/public/images/fixture.png';

test('schema real cobre dez coleções e fingerprints são determinísticos', () => {
  assert.equal(schema.length, 10);
  assert.equal(fingerprint({ a: 1, b: 2 }), fingerprint({ b: 2, a: 1 }));
  assert.notEqual(fingerprint([1, 2]), fingerprint([2, 1]));
});

test('campos de revisão são isolados sem resolver owner ou slug provisório', () => {
  const input = plan([
    fixture(
      'publications',
      'number/1',
      {
        title: 'Fixture',
        year: 2020,
        authors: [{ name: 'Fixture' }],
        citationSource: 'Fixture',
      },
      'review-required',
    ),
  ]);
  const before = JSON.stringify(input);
  const result = buildPayloadContract(input, schema, empty, noPosts, []);
  const item = result.records[0];
  assert.deepEqual(item.candidateFields, { title: 'Fixture', year: 2020 });
  assert.deepEqual(item.reviewMetadata.authors, [{ name: 'Fixture' }]);
  assert.deepEqual(item.pending, ['owner', 'slug']);
  assert.equal(result.readyForImport, false);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(buildPayloadContract(input, schema, empty, noPosts, []), result);
});

test('mídia mantém digest original, caminho e direitos não comprovados', () => {
  const digest = 'a'.repeat(40);
  const result = buildPayloadContract(
    plan([
      fixture(
        'media',
        mediaPath,
        {
          sourcePath: mediaPath,
          sha256: 'b'.repeat(64),
          mime: 'image/png',
          rights: 'unverified',
        },
        'review-required',
      ),
    ]),
    schema,
    empty,
    noPosts,
    [{ filename: mediaPath, gitSha: digest }],
  );
  const item = result.records[0];
  assert.equal(item.candidateFields.sourceDigest, digest);
  assert.equal(item.reviewMetadata.sha256, 'b'.repeat(64));
  assert.equal(item.candidateFields.rights, 'unverified');
  assert.ok(item.pending.includes('alt'));
  assert.ok(item.pending.includes('title'));
  assert.ok(item.pending.includes('upload-bytes'));
  assert.ok(!Object.hasOwn(item.candidateFields, 'slug'));
});

test('campos protegidos, desconhecidos e valores inválidos não entram no candidato', () => {
  const result = buildPayloadContract(
    plan([
      fixture('people', 'fixture', {
        title: 'Fixture',
        membership: 'unknown',
        owner: 1,
        publicEmail: 'fixture@example.invalid',
        unexpected: 'value',
      }),
    ]),
    schema,
    empty,
    noPosts,
    [],
  );
  assert.deepEqual(result.records[0].candidateFields, { title: 'Fixture', slug: 'fixture' });
  assert.equal(result.summary.fieldIssues, 4);
});

test('blocos aceitam relações simbólicas, nunca IDs de mídia fornecidos', () => {
  const valid = {
    source: 'nodes/0',
    data: { blockType: 'image', alt: 'Fixture' },
    mediaRef: '/images/fixture.png',
  };
  const result = reviewBody(body, [valid], new Set([mediaPath]));
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.candidates[0].relations, [
    { field: 'media', collection: 'media', key: mediaPath },
  ]);
  assert.equal(reviewBody(body, [valid], new Set()).candidates.length, 0);
  const invalid = { ...valid, data: { ...valid.data, media: 1 } };
  assert.equal(reviewBody(body, [invalid], new Set([mediaPath])).candidates.length, 0);
});

test('validação recursiva recusa links inseguros, HTML arbitrário e listas inválidas', () => {
  const result = reviewBody(
    body,
    [
      {
        source: 'a',
        data: {
          blockType: 'paragraph',
          runs: [{ text: 'Fixture', format: 'plain', href: 'javascript:alert(1)' }],
        },
      },
      { source: 'b', data: { blockType: 'html', html: '<script>' } },
      { source: 'c', data: { blockType: 'list', style: 'unordered', items: [] } },
    ],
    new Set(),
  );
  assert.equal(result.candidates.length, 0);
  assert.equal(result.issues.length, 3);
});

test('plano com destino inexistente ou autorização indevida é recusado', () => {
  const input = plan([
    fixture('people', 'fixture', { title: 'Fixture' }, 'stable-source', [
      { field: 'portrait', collection: 'media', key: mediaPath },
    ]),
  ]);
  assert.throws(() => buildPayloadContract(input, schema, empty, noPosts, []), /Identity review/);
  assert.throws(
    () => buildPayloadContract({ ...input, readyForImport: true }, schema, empty, noPosts, []),
    /Invalid identity plan/,
  );
});
