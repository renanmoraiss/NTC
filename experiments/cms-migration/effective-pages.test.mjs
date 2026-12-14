import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewEffectivePages } from './effective-pages.mjs';
import { loadEffectivePageSources } from './effective-pages-sources.mjs';

test('14 páginas reconhecidas sem modificar as fontes ou autorizar importação', () => {
  const input = loadEffectivePageSources();
  const before = JSON.stringify(input);
  const report = reviewEffectivePages(input);
  assert.equal(report.readyForImport, false);
  assert.equal(report.pages.length, 14);
  assert.ok(report.pages.every((page) => page.readyForImport === false));
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(reviewEffectivePages(input), report);
});

test('quatro páginas técnicas mantêm métodos, grupos e apenas a primeira foto', () => {
  const input = loadEffectivePageSources();
  const report = reviewEffectivePages(input);
  for (const [slug, lab] of Object.entries(input.laboratories)) {
    const page = report.pages.find((item) => item.slug === slug);
    assert.ok(page.blocks.some((block) => block.data.text === lab.heading));
    for (const [index, method] of lab.methods.entries()) {
      const path = 'laboratoryPages/' + slug + '/methods/' + index;
      assert.ok(
        page.blocks.some(
          (block) => block.source === path + '/title' && block.data.text === method.title,
        ),
      );
      for (const [i, group] of (method.groups ?? []).entries()) {
        const list = page.blocks.find((block) => block.source === path + '/groups/' + i + '/items');
        assert.deepEqual(
          list.data.items.map((item) => item.runs[0].text),
          group.items,
        );
      }
    }
    assert.deepEqual(
      page.media.filter((item) => item.role === 'gallery').map((item) => item.src),
      lab.photos.slice(0, 1).map((photo) => photo.src),
    );
  }
});

test('caracterização e P&D usam os módulos especializados, não propostas editoriais', () => {
  const input = loadEffectivePageSources();
  const report = reviewEffectivePages(input);
  for (const [slug, records, field, prefix] of [
    [
      'caracterizacao-de-materiais',
      input.characterization,
      'techniques',
      'characterizationServices',
    ],
    ['projeto-de-p-e-d', input.research, 'topics', 'researchDevelopmentAreas'],
  ]) {
    const page = report.pages.find((item) => item.slug === slug);
    for (const [index, record] of records.entries()) {
      const source = prefix + '/' + index + '/' + field;
      const list = page.blocks.find((block) => block.source === source);
      assert.deepEqual(
        list.data.items.map((item) => item.runs[0].text),
        record[field],
      );
    }
  }
});

test('diretórios e arquivos não duplicam entidades em blocos de texto', () => {
  const report = reviewEffectivePages(loadEffectivePageSources());
  const page = (slug) => report.pages.find((item) => item.slug === slug);
  const keys = (slug, kind) => page(slug).references.find((item) => item.kind === kind).keys;
  assert.equal(keys('quem-somos', 'people').length, 12);
  assert.equal(keys('equipamentos', 'laboratories').length, 6);
  assert.equal(keys('equipamentos', 'software').length, 9);
  assert.equal(keys('parceiros', 'partners').length, 17);
  assert.equal(keys('publicacoes', 'publications').length, 44);
  assert.equal(page('cursos').blocks.length, 3);
  assert.equal(page('eventos').references[0].kind, 'generated-archive');
  assert.equal(page('ultimas-noticias').references[0].kind, 'generated-archive');
  assert.ok(page('quem-somos').issues.includes('specialized-body-not-projected'));
  assert.equal(page('quem-somos').media[0].caption, null);
  assert.equal(page('projeto-de-p-e-d').blocks[0].data.runs[0].text, 'Pesquisa & Desenvolvimento');
});

test('recusa catálogo divergente e mudança de texto literal no renderer', () => {
  const input = loadEffectivePageSources();
  const page = input.catalog.pages.find((item) => item.slug === 'cursos');
  assert.throws(
    () => reviewEffectivePages({ ...input, catalog: { pages: [...input.catalog.pages, page] } }),
    /Duplicate page/,
  );
  assert.throws(
    () =>
      reviewEffectivePages({
        ...input,
        catalog: { pages: input.catalog.pages.filter((item) => item !== page) },
      }),
    /Missing institutional page/,
  );
  assert.throws(
    () =>
      reviewEffectivePages({
        ...input,
        components: {
          ...input.components,
          'institutional-page': input.components['institutional-page'].replace(
            'Formação e capacitação técnica',
            'Texto divergente',
          ),
        },
      }),
    /Presentation literal changed/,
  );
});
