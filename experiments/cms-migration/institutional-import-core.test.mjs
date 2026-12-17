import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { compileInstitutionalBatch, classifyManagedDraft } from './institutional-import.mts';
// Synthetic schema isolates the compiler from Payload and module-loader hooks.
const schema = [
  {
    slug: 'entries',
    fields: [
      { name: 'slug', type: 'text' },
      { name: 'title', type: 'text' },
      { name: 'kind', type: 'select' },
      { name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true },
      { name: 'body', type: 'blocks', blocks: [{ slug: 'image' }] },
    ],
  },
  { slug: 'categories', fields: [{ name: 'slug', type: 'text' }, { name: 'title', type: 'text' }] },
  { slug: 'media', fields: [{ name: 'sourcePath', type: 'text' }, { name: 'rights', type: 'select' }] },
  ...['laboratories', 'equipment', 'people', 'publications', 'partners', 'projects', 'services'].map(
    (slug) => ({ slug, fields: [] }),
  ),
];
const media = 'media:web/public/images/fixture.png';
const cat = 'categories:fixture';
const entry = 'entries:fixture';
const record = (id, fields, relations = [], body = null) => ({
  id,
  source: id,
  candidateFields: fields,
  relations,
  body,
  pending: ['owner'],
  blockers: ['not-authorized-for-write'],
  fieldIssues: [],
});
function fixture() {
  const records = [
    record(
      entry,
      { slug: 'fixture', title: 'Entry', kind: 'post' },
      [{ field: 'categories', collection: 'categories', key: 'fixture' }],
      {
        issues: [],
        candidates: [
          {
            index: 0,
            source: 'nodes/0',
            fields: { blockType: 'image', alt: 'Fixture' },
            relations: [
              { field: 'media', collection: 'media', key: 'web/public/images/fixture.png' },
            ],
          },
        ],
      },
    ),
    record(cat, { slug: 'fixture', title: 'Category' }),
    record(media, { sourcePath: 'web/public/images/fixture.png', rights: 'unverified' }),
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
  const proposals = records.map((item) => ({
    id: item.id,
    source: item.source,
    sourceFingerprint: fingerprint(item.source),
    candidateFingerprint: fingerprint(item),
    status: 'pending-review',
    ...(item.id === media
      ? {
          kind: 'media',
          proposedFilename: 'fixture.png',
          byteDigest: 'a'.repeat(64),
          bytes: 20,
          mime: 'image/png',
        }
      : { kind: 'existing-source-slug', proposedSlug: 'fixture' }),
  }));
  const identities = {
    readyForImport: false,
    summary: { authorized: 0 },
    contractFingerprint: contract.contractFingerprint,
    identityFingerprint: contract.identityFingerprint,
    proposals,
    proposalFingerprint: fingerprint(proposals),
  };
  return { contract, identities };
}
const compile = (input) => compileInstitutionalBatch(input.contract, input.identities, schema);
function rehash(input) {
  input.contract.contractFingerprint = fingerprint(input.contract.records);
  input.identities.contractFingerprint = input.contract.contractFingerprint;
  input.identities.proposals.forEach((item, index) => {
    item.candidateFingerprint = fingerprint(input.contract.records[index]);
  });
  input.identities.proposalFingerprint = fingerprint(input.identities.proposals);
}

test('lote ordena relações de topo e imagens internas sem gerar IDs físicos', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const result = compile(input);
  assert.deepEqual(
    result.operations.map((item) => item.id),
    [cat, media, entry],
  );
  assert.deepEqual(result.operations[2].dependencies, [cat, media]);
  assert.equal(result.operations[2].body[0].mediaTarget, media);
  assert.equal(result.summary.nestedMediaRelations, 1);
  assert.equal(result.summary.topLevelRelations, 1);
  assert.equal(result.summary.blocked, 3);
  assert.equal(result.summary.authorized, 0);
  assert.equal(result.readyForImport, false);
  assert.deepEqual(compile(input), result);
  assert.equal(JSON.stringify(input), before);
});

test('hash divergente, mudança de autorização ou proposta trocada são recusados', () => {
  const input = fixture();
  input.contract.records[0].candidateFields.title = 'Other';
  assert.throws(() => compile(input), /Invalid blocked import review/);
  const second = fixture();
  second.identities.summary.authorized = 1;
  assert.throws(() => compile(second), /Invalid blocked import review/);
  const third = fixture();
  third.identities.proposals[0].candidateFingerprint = 'b'.repeat(64);
  third.identities.proposalFingerprint = fingerprint(third.identities.proposals);
  assert.throws(() => compile(third), /Candidate and identity mismatch/);
});

test('relação aninhada ausente e campo físico injetado são recusados mesmo após rehash', () => {
  const input = fixture();
  input.contract.records[0].body.candidates[0].relations[0].key = 'missing';
  rehash(input);
  assert.throws(() => compile(input), /Invalid nested media relation/);
  const second = fixture();
  second.contract.records[0].candidateFields.owner = 1;
  rehash(second);
  assert.throws(() => compile(second), /Unexpected scalar import field/);
});

test('classificação exige proveniência persistente, não apenas igualdade de slug e conteúdo', () => {
  const projectedData = { title: 'Fixture', owner: 5, categories: [9, 8] };
  const expected = {
    id: entry,
    collection: 'entries',
    operationFingerprint: fingerprint('operation'),
    dataFingerprint: fingerprint(projectedData),
    lookup: { field: 'slug', value: 'fixture' },
  };
  const doc = { id: 7, lookupValue: 'fixture', status: 'draft', projectedData };
  const row = {
    id: entry,
    collection: 'entries',
    documentId: 7,
    operationFingerprint: expected.operationFingerprint,
    dataFingerprint: expected.dataFingerprint,
  };
  assert.equal(classifyManagedDraft(expected, [], []), 'create-candidate');
  assert.equal(classifyManagedDraft(expected, [doc], []), 'conflict-unmanaged');
  assert.equal(classifyManagedDraft(expected, [], [row]), 'conflict-missing-document');
  assert.equal(classifyManagedDraft(expected, [doc], [row]), 'same-candidate');
  assert.equal(classifyManagedDraft(expected, [doc, doc], [row]), 'conflict-ambiguous');
  assert.equal(classifyManagedDraft(expected, [{ ...doc, id: 8 }], [row]), 'conflict-divergent');
  assert.equal(
    classifyManagedDraft(expected, [{ ...doc, status: 'published' }], [row]),
    'conflict-divergent',
  );
  assert.equal(
    classifyManagedDraft(
      expected,
      [{ ...doc, projectedData: { ...projectedData, categories: [8, 9] } }],
      [row],
    ),
    'conflict-divergent',
  );
});

test('refuses dependency cycles and preserves the exact batch fingerprint domain', () => {
  const input = fixture();
  const result = compile(input);
  const { batchFingerprint, summary, ...payload } = result;
  assert.equal(batchFingerprint, fingerprint(payload));
  const cyclicSchema = structuredClone(schema);
  cyclicSchema.find((item) => item.slug === 'categories').fields.push({
    name: 'entry', type: 'relationship', relationTo: 'entries',
  });
  input.contract.records[1].relations.push({ field: 'entry', collection: 'entries', key: 'fixture' });
  rehash(input);
  assert.throws(
    () => compileInstitutionalBatch(input.contract, input.identities, cyclicSchema),
    /Import dependency cycle/,
  );
});
