import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileInstitutional } from './institutional-reconciliation.mjs';

function fixture() {
  return {
    currentTeam: [{ slug: 'one', name: 'One', photo: '/images/one.png' }],
    teamRecords: [
      { slug: 'one', name: 'One' },
      { slug: 'two', name: 'Two' },
    ],
    formerTeam: [
      { slug: 'two', name: 'Two', group: 'mestrado' },
      { name: 'Unknown', group: 'outros' },
    ],
    partnerRecords: [{ label: 'Partner', category: 'industrias', image: '/images/one.png' }],
    publications: [
      { number: 1, title: 'Title', year: 2019, source: 'Journal', authors: [{ name: 'One' }] },
    ],
    editorialSlugs: ['thermal'],
    technicalSlugs: ['thermal'],
    catalog: {
      pages: [
        { slug: 'thermal' },
        {
          slug: 'projetos',
          nodes: [
            {
              type: 'element',
              tag: 'section',
              children: [
                {
                  type: 'element',
                  attrs: { 'data-layout': 'row' },
                  children: Array.from({ length: 6 }, () => ({
                    type: 'element',
                    attrs: { 'data-layout': 'column' },
                  })),
                },
              ],
            },
          ],
        },
      ],
    },
    infrastructure: { labs: [{ slug: 'lab', techniques: ['thermal'] }] },
    manifest: [{ filename: 'web/public/images/one.png' }],
  };
}

test('vínculo vigente prevalece e biografia permanece referenciada', () => {
  const result = reconcileInstitutional(fixture());
  assert.equal(result.people.length, 2);
  assert.equal(result.people[0].membership, 'current');
  assert.equal(result.people[0].sources.length, 2);
  assert.equal(result.people[1].membership, 'former');
  assert.equal(result.pendingPeople.length, 1);
  assert.equal(result.issues.length, 0);
});

test('recusa sobreposição de vínculo e duplicidade', () => {
  const input = fixture();
  input.formerTeam.push({ slug: 'one', name: 'One', group: 'outros' });
  input.currentTeam.push(input.currentTeam[0]);
  const result = reconcileInstitutional(input);
  const codes = result.issues.map((item) => item.code);
  assert.ok(codes.includes('former-current-slug-overlap'));
  assert.ok(codes.includes('duplicate-current-slug'));
  assert.equal(result.people[0].membership, 'current');
});

test('não funde pessoas pelo nome', () => {
  const input = fixture();
  input.teamRecords.push({ slug: 'other', name: 'One' });
  const result = reconcileInstitutional(input);
  assert.equal(result.people.length, 3);
  assert.ok(result.issues.some((item) => item.code === 'same-name-review'));
});

test('parceiros e publicações não ganham relações presumidas', () => {
  const input = fixture();
  input.partnerRecords.push(input.partnerRecords[0]);
  input.publications.push(input.publications[0]);
  const result = reconcileInstitutional(input);
  assert.equal(result.partners.length, 1);
  assert.equal(result.publications.length, 1);
  assert.equal(result.publications[0].personRelations.length, 0);
  assert.equal(result.issues.length, 2);
});

test('serviços preservam relações técnicas e detectam referência desconhecida', () => {
  const input = fixture();
  input.infrastructure.labs[0].techniques.push('unknown', 'thermal');
  const result = reconcileInstitutional(input);
  assert.equal(result.services[0].laboratories.length, 1);
  assert.equal(result.issues.length, 2);
});

test('projetos conservam posição sem inventar identificador', () => {
  const input = fixture();
  assert.equal(reconcileInstitutional(input).projects.length, 6);
  input.catalog.pages[1].nodes = [];
  const result = reconcileInstitutional(input);
  assert.equal(result.projects.length, 0);
  assert.ok(result.issues.some((item) => item.code === 'project-layout-review'));
});

test('determinismo, nenhuma mutação e nenhuma autorização de importação', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  assert.equal(
    JSON.stringify(reconcileInstitutional(input)),
    JSON.stringify(reconcileInstitutional(input)),
  );
  assert.equal(JSON.stringify(input), before);
  assert.equal(reconcileInstitutional(input).readyForImport, false);
});
