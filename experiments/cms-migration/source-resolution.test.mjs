import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSourceFields } from './source-resolution.mjs';

const record = (collection, key, data, identityStatus = 'stable-source') => ({
  collection,
  key,
  source: 'fixture/' + key,
  data,
  identityStatus,
  relations: [],
  blockers: ['owner-not-resolved'],
});
function fixture() {
  const authors = [{ name: 'Fixture Author' }];
  const plan = {
    readyForImport: false,
    summary: { errors: 0 },
    records: [
      record('entries', 'post', { kind: 'post', sourceDate: '2020-01-01T01:02:03' }),
      record('laboratories', 'lab', { code: 'L', title: 'Lab' }),
      record('equipment', 'software/0', { title: 'Software' }, 'review-required'),
      record(
        'publications',
        'number/1',
        { title: 'Paper', year: 2020, authors, citationSource: 'Journal' },
        'review-required',
      ),
      record('projects', 'nodes/1', { sourceRoot: 'nodes/1' }, 'review-required'),
      record('media', 'web/public/images/a.png', { rights: 'unverified' }, 'review-required'),
    ],
  };
  const input = {
    infrastructure: {
      labs: [
        { slug: 'lab', code: 'L', name: 'Lab', pnipe: 'https://example.invalid/lab', pages: '1' },
      ],
      software: [{ name: 'Software', vendor: 'Vendor', license: 'License' }],
    },
  };
  const posts = {
    posts: [
      {
        slug: 'post',
        status: 'recognized',
        sourceDate: '2020-01-01T01:02:03',
        presentation: { excerpt: 'Excerpt', dateInput: '2020-01-01', archiveNote: null },
      },
    ],
  };
  const specialized = {
    pages: [
      {
        slug: 'publicacoes',
        groups: [
          {
            year: 2020,
            records: [
              {
                number: 1,
                title: 'Paper',
                authors,
                citationSource: 'Journal',
                source: 'publication/1',
              },
            ],
          },
        ],
      },
      {
        slug: 'projetos',
        cards: [
          {
            sourceRoot: 'nodes/1',
            review: {
              blocks: [
                { source: 'nodes/0/children/0', data: { blockType: 'heading', text: 'Area' } },
                { source: 'nodes/0/children/1', data: { blockType: 'heading', text: 'Project' } },
                {
                  source: 'nodes/0/children/2',
                  data: {
                    blockType: 'paragraph',
                    runs: [{ text: 'Description', format: 'plain' }],
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  return { plan, input, posts, specialized };
}
const run = (f) => resolveSourceFields(f.plan, f.input, f.posts, f.specialized);

test('campos comprovados são acrescentados sem alterar as fontes ou liberar gravação', () => {
  const f = fixture();
  const before = JSON.stringify(f);
  const result = run(f);
  assert.equal(JSON.stringify(f), before);
  assert.equal(result.review.summary.resolvedFieldCandidates, 5);
  assert.equal(result.review.summary.enrichedRecords, 4);
  assert.equal(result.plan.records[0].data.summary, 'Excerpt');
  assert.equal(result.plan.records[1].data.registryUrl, 'https://example.invalid/lab');
  assert.equal(result.plan.records[3].data.citation, 'Fixture Author . Paper. Journal, 2020.');
  assert.equal(result.plan.records[4].data.title, 'Project');
  assert.equal(result.plan.records[4].data.description, 'Description');
  assert.equal(result.plan.readyForImport, false);
  assert.equal(result.review.summary.authorized, 0);
  assert.deepEqual(run(f), result);
});

test('datas sem fuso e informações de licença permanecem evidências, não campos inventados', () => {
  const result = run(fixture());
  assert.ok(!Object.hasOwn(result.plan.records[0].data, 'publicationDate'));
  assert.ok(!Object.hasOwn(result.plan.records[2].data, 'brand'));
  assert.ok(result.review.details.some((item) => item.values.license === 'License'));
  assert.ok(result.review.details.some((item) => item.values.displayDate === '2020-01-01'));
  assert.equal(result.review.summary.slugDecisions, 3);
  assert.equal(result.review.summary.mediaIdentityDecisions, 1);
  assert.equal(result.review.summary.ownerDecisions, 6);
});

test('alteração de fonte ou estrutura de projeto interrompe a resolução', () => {
  const f = fixture();
  f.specialized.pages[0].groups[0].records[0].title = 'Divergent';
  assert.throws(() => run(f), /Publication source mismatch/);
  const g = fixture();
  g.specialized.pages[1].cards[0].review.blocks.pop();
  assert.throws(() => run(g), /Project text structure changed/);
});

test('valor anterior divergente não é sobrescrito e autorização indevida é recusada', () => {
  const f = fixture();
  f.plan.records[0].data.summary = 'Different';
  assert.throws(() => run(f), /Conflicting source field/);
  const g = fixture();
  g.plan.readyForImport = true;
  assert.throws(() => run(g), /Invalid source review plan/);
});
