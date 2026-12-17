import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewSpecializedPages } from './specialized-pages.mjs';
import { loadSpecializedPageSources } from './specialized-pages-sources.mjs';
import { loadSpecializedPageSources as typedLoader } from './specialized-pages-sources.mts';

test('legacy facade preserves the typed asynchronous loader', () => {
  assert.equal(loadSpecializedPageSources, typedLoader);
});

const input = await loadSpecializedPageSources();
const originalInput = JSON.stringify(input);
const report = reviewSpecializedPages(input);
const page = (slug) => report.pages.find((item) => item.slug === slug);

test('cinco componentes com projeção determinística e sem autorização de escrita', () => {
  assert.equal(report.readyForImport, false);
  assert.equal(report.pages.length, 5);
  assert.deepEqual(reviewSpecializedPages(input), report);
  assert.equal(JSON.stringify(input), originalInput);
});

test('equipe e coordenação preservam identidade, ordem e grupos históricos', () => {
  const about = page('quem-somos');
  assert.equal(about.principles.length, 3);
  assert.equal(about.coordination.education.length, 3);
  assert.equal(about.coordination.experience.length, 3);
  assert.deepEqual(
    about.directory.current.map((person) => person.key),
    input.currentTeam.map((person) => person.slug),
  );
  const former = about.directory.formerGroups.flatMap((group) => group.members);
  assert.equal(former.length, 25);
  assert.equal(former.filter((person) => person.key === null).length, 13);
  assert.equal(about.hangar.photo.availability, 'not-verified');
  assert.ok(about.directory.current.some((person) => person.key === about.coordination.key));
});

test('equipamentos preservam destaques sem inventar vínculo com itens de inventário', () => {
  const equipment = page('equipamentos');
  assert.equal(equipment.labs.length, 6);
  assert.equal(equipment.software.length, 9);
  for (const [index, lab] of input.infrastructure.labs.entries()) {
    assert.deepEqual(
      equipment.labs[index].highlights,
      input.getLaboratoryPresentation(lab).highlights,
    );
    assert.equal(equipment.labs[index].href, input.laboratoryHref(lab));
  }
  assert.ok(equipment.software.every((item) => item.identityStatus === 'review-required'));
});

test('parceiros agrupados mantêm logotipos e rótulos originais', () => {
  const groups = page('parceiros').groups;
  assert.deepEqual(
    groups.map((group) => group.key),
    ['industrias', 'academico', 'instituicoes'],
  );
  const records = groups.flatMap((group) => group.records);
  assert.equal(records.length, 17);
  for (const record of records) {
    const original = input.partners[Number(record.source.split('/')[1])];
    assert.equal(record.label, original.label);
    assert.equal(record.logo.src, original.image);
    assert.equal(record.identityStatus, 'review-required');
  }
});

test('seis projetos e linhas de apoio mantêm caminhos originais', () => {
  const result = page('projetos');
  const original = input.catalog.pages.find((item) => item.slug === 'projetos');
  assert.equal(result.cards.length, 6);
  assert.equal(result.supporting.length, 3);
  for (const card of result.cards) {
    const node = card.sourceRoot.split('/').reduce((value, part) => value[part], original);
    assert.equal(node.attrs['data-layout'], 'column');
    assert.equal(card.identityStatus, 'review-required');
    assert.equal(card.review.readyForImport, false);
  }
  for (const row of result.supporting) {
    const node = row.sourceRoot.split('/').reduce((value, part) => value[part], original);
    assert.equal(node.attrs['data-layout'], 'row');
    assert.equal(row.review.readyForImport, false);
  }
});

test('44 publicações conservam autoria textual, numeração e agrupamento anual', () => {
  const groups = page('publicacoes').groups;
  const records = groups.flatMap((group) => group.records);
  const original = input.publications(
    input.catalog.pages.find((item) => item.slug === 'publicacoes').nodes,
  );
  assert.equal(records.length, 44);
  assert.deepEqual(
    groups.map((group) => group.year),
    [...new Set(original.map((item) => item.year))].sort((a, b) => b - a),
  );
  for (const record of records) {
    const item = original.find((entry) => entry.number === record.number);
    assert.equal(record.title, item.title);
    assert.deepEqual(record.authors, item.authors);
    assert.equal(record.citationSource, item.source);
    assert.deepEqual(record.personRelations, []);
  }
});

test('recusa divergência literal, sobreposição de equipe e agrupamento desconhecido', () => {
  assert.throws(
    () =>
      reviewSpecializedPages({
        ...input,
        components: {
          ...input.components,
          'about-page': input.components['about-page'].replace(
            'Ciência, tecnologia e desenvolvimento',
            'Outro título',
          ),
        },
      }),
    /Specialized presentation changed/,
  );
  assert.throws(
    () =>
      reviewSpecializedPages({
        ...input,
        formerTeam: [...input.formerTeam, { ...input.currentTeam[0], group: 'outros' }],
      }),
    /Membership overlap/,
  );
  assert.throws(
    () =>
      reviewSpecializedPages({
        ...input,
        partners: [...input.partners, { label: 'Fixture', category: 'unknown' }],
      }),
    /Partner grouping mismatch/,
  );
});
