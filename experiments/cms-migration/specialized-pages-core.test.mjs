import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { reviewSpecializedPages } from './specialized-pages.mjs';

const element = (tag, attrs, children) => ({ type: 'element', tag, attrs, children });
const row = (children) => element('div', { 'data-layout': 'row' }, children);
const column = (text) =>
  element('div', { 'data-layout': 'column' }, [{ type: 'text', text }]);

// Synthetic literal evidence isolates the projection rules, not renderer equivalence.
// The existing integration suite verifies the actual website components separately.
const source = readFileSync(new URL('./specialized-pages.mts', import.meta.url), 'utf8');
const literalEvidence = (helper) =>
  [...source.matchAll(new RegExp(String.raw`\b${helper}\(\s*'([^']*)'`, 'g'))]
    .map((match) => match[1])
    .join('\n');

function fixture() {
  return {
    components: {
      'about-page': literalEvidence('about'),
      'records-directory': literalEvidence('directory'),
      'report-infrastructure': literalEvidence('infrastructure'),
      'institutional-page': literalEvidence('render'),
    },
    catalog: {
      pages: ['quem-somos', 'equipamentos', 'parceiros', 'projetos', 'publicacoes'].map((slug) => ({
        slug,
        kind: 'page',
        title: slug,
        nodes:
          slug === 'projetos'
            ? [element('section', {}, [row(Array.from({ length: 6 }, (_, i) => column('Card ' + i))), row([column('Support')])])]
            : [],
      })),
    },
    manifest: [],
    currentTeam: [{ slug: 'coordinator', name: 'Antonio Carlos Ancelotti Junior', photo: '/images/coordinator.jpg', portrait: { x: 50 } }],
    formerTeam: [{ name: 'Former', group: 'outros' }, { slug: 'former', name: 'Referenced', group: 'outros' }],
    formerGroups: [{ id: 'outros', label: 'Others' }],
    formerSummaries: { former: 'Historical summary' },
    partners: [{ label: 'Partner', category: 'industrias', image: '/images/partner.jpg' }],
    partnerNames: { industrias: 'Industry', academico: 'Academic', instituicoes: 'Institutions' },
    partnerDescriptions: { industrias: 'A', academico: 'B', instituicoes: 'C' },
    infrastructure: { labs: [{ slug: 'lab', code: 'LAB' }], software: [{ name: 'Software' }] },
    getLaboratoryPresentation: () => ({ shortName: 'Lab', highlights: ['Highlight'] }),
    laboratoryHref: (lab) => '/laboratorios/' + lab.slug + '/',
    reportPhotoPath: (id) => '/images/' + id + '.jpg',
    publications: () => [
      { number: 1, year: 2020, title: 'First', authors: [{ name: 'Author' }], source: 'Citation A' },
      { number: 2, year: 2024, title: 'Second', authors: [{ name: 'Author' }], source: 'Citation B' },
    ],
  };
}

test('preserves the five page projections and logical identities without mutation or authorization', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const report = reviewSpecializedPages(input);
  assert.equal(report.readyForImport, false);
  assert.deepEqual(report.pages.map((page) => page.slug), ['quem-somos', 'equipamentos', 'parceiros', 'projetos', 'publicacoes']);
  const [about, equipment, partners, projects, publications] = report.pages;
  assert.equal(about.coordination.key, 'coordinator');
  assert.deepEqual(about.directory.formerGroups[0].members.map((person) => person.key), [null, 'former']);
  assert.equal(about.directory.formerGroups[0].members[1].summary, 'Historical summary');
  assert.deepEqual(equipment.labs[0].highlights, ['Highlight']);
  assert.equal(partners.groups[0].records[0].logo.src, '/images/partner.jpg');
  assert.equal(projects.cards.length, 6);
  assert.equal(projects.cards[0].sourceRoot, 'nodes/0/children/0/children/0');
  assert.equal(projects.supporting[0].sourceRoot, 'nodes/0/children/1');
  assert.ok(projects.cards.every((card) => card.review.readyForImport === false));
  assert.deepEqual(publications.groups.map((group) => group.year), [2024, 2020]);
  assert.deepEqual(publications.groups[0].records[0].personRelations, []);
  assert.deepEqual(reviewSpecializedPages(input), report);
  assert.equal(JSON.stringify(input), before);
});

test('rejects missing components, changed literal evidence and overlapping identities', () => {
  const missing = fixture();
  delete missing.components['about-page'];
  assert.throws(() => reviewSpecializedPages(missing), /Specialized presentation changed/);
  const changed = fixture();
  changed.components['about-page'] = changed.components['about-page'].replace('Quem Somos', 'Changed');
  assert.throws(() => reviewSpecializedPages(changed), /Specialized presentation changed/);
  const overlap = fixture();
  overlap.formerTeam[0].slug = 'coordinator';
  assert.throws(() => reviewSpecializedPages(overlap), /Membership overlap/);
  const partner = fixture();
  partner.partners[0].category = 'unknown';
  assert.throws(() => reviewSpecializedPages(partner), /Partner grouping mismatch/);
});

test('rejects missing project sections and rows and unexpected card counts', () => {
  const input = fixture();
  const page = input.catalog.pages.find((item) => item.slug === 'projetos');
  page.nodes[0].children[0].children.pop();
  assert.throws(() => reviewSpecializedPages(input), /Project structure changed/);
  page.nodes[0].children = [];
  assert.throws(() => reviewSpecializedPages(input), /Missing project rows/);
  page.nodes = [];
  assert.throws(() => reviewSpecializedPages(input), /Missing project section/);
});
