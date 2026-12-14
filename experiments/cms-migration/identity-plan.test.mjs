import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildIdentityPlan, reviewIdentityGraph } from './identity-plan.mjs';
import { reviewEffectivePosts } from './effective-posts.mjs';
import { reviewSpecializedPages } from './specialized-pages.mjs';
import { loadSpecializedPageSources } from './specialized-pages-sources.mjs';

const record = (
  collection,
  key,
  relations = [],
  blockers = [],
  identityStatus = 'stable-source',
) => ({
  collection,
  key,
  relations,
  blockers,
  identityStatus,
});
const relation = (field, collection, key) => ({ field, collection, key });

test('mídia usa caminho de origem e bloqueia dependentes antes de qualquer escrita', () => {
  const path = 'web/public/images/test.png';
  const graph = reviewIdentityGraph([
    record('people', 'fixture', [relation('portrait', 'media', path)]),
    record('media', path, [], ['rights-review'], 'review-required'),
  ]);
  assert.deepEqual(graph.issues, []);
  assert.deepEqual(graph.order, ['media:' + path, 'people:fixture']);
  assert.deepEqual(graph.blocked, graph.order);
});

test('mesmo slug em coleções diferentes não é duplicação de identidade', () => {
  const graph = reviewIdentityGraph([record('people', 'fixture'), record('partners', 'fixture')]);
  assert.equal(graph.order.length, 2);
  assert.deepEqual(graph.issues, []);
});

test('identidade duplicada e relação sem destino invalidam todo o plano', () => {
  const graph = reviewIdentityGraph([
    record('people', 'fixture'),
    record('people', 'fixture'),
    record('partners', 'other', [relation('logo', 'media', 'missing')]),
  ]);
  assert.ok(graph.issues.some((issue) => issue.code === 'duplicate-identity'));
  assert.ok(graph.issues.some((issue) => issue.code === 'missing-target'));
  assert.deepEqual(graph.blocked, graph.order);
});

test('coleção alvo incorreta, cardinalidade e campo inexistente são recusados', () => {
  const graph = reviewIdentityGraph([
    record('media', 'a'),
    record('media', 'b'),
    record('partners', 'fixture', [
      relation('logo', 'media', 'a'),
      relation('logo', 'media', 'b'),
      relation('unknown', 'media', 'a'),
    ]),
    record('people', 'fixture', [relation('portrait', 'partners', 'fixture')]),
  ]);
  assert.equal(graph.issues.length, 3);
  assert.deepEqual(graph.blocked, graph.order);
});

test('chave provisória permanece bloqueada mesmo sem outros impedimentos', () => {
  const graph = reviewIdentityGraph([record('projects', 'nodes/0', [], [], 'review-required')]);
  assert.deepEqual(graph.issues, []);
  assert.deepEqual(graph.blocked, ['projects:nodes/0']);
});

test('catálogo real cobre dez coleções sem atribuir IDs, contatos ou direitos', async () => {
  const input = await loadSpecializedPageSources();
  // Synthetic metadata only; the CLI performs actual binary audit.
  const mediaAudit = {
    integrityPassed: true,
    readyForImport: false,
    files: input.manifest.map((item) => ({
      filename: item.filename,
      integrityPassed: true,
      cmsCompatible: !item.filename.endsWith('.gif'),
      sha256: item.sha256 ?? '0'.repeat(64),
      mime: null,
    })),
  };
  const sources = {
    ...input,
    categoryTitles: {
      compositos: 'Compósitos',
      eventos: 'Eventos',
      cursos: 'Cursos',
      'ultimas-noticias': 'Últimas Notícias',
    },
    posts: reviewEffectivePosts(input.catalog, input.manifest),
    specialized: reviewSpecializedPages(input),
    mediaAudit,
  };
  const before = JSON.stringify(sources);
  const report = buildIdentityPlan(sources);
  assert.equal(report.readyForImport, false);
  assert.deepEqual(report.summary.collections, {
    categories: 3,
    entries: 32,
    services: 4,
    laboratories: 6,
    equipment: 80,
    people: 37,
    partners: 17,
    publications: 44,
    projects: 6,
    media: 139,
  });
  assert.equal(report.summary.records, 368);
  assert.equal(report.summary.blocked, 368);
  assert.equal(report.summary.errors, 0);
  assert.equal(report.summary.stableSourceKeys, 140);
  assert.equal(report.summary.reviewRequired, 228);
  assert.equal(
    report.records.filter(
      (item) =>
        item.collection === 'entries' && item.relations.some((ref) => ref.field === 'cover'),
    ).length,
    18,
  );
  assert.equal(
    report.records.filter(
      (item) => item.collection === 'people' && item.identityStatus === 'review-required',
    ).length,
    13,
  );
  assert.ok(
    report.records
      .filter((item) => item.collection === 'publications')
      .every((item) => item.relations.length === 0),
  );
  assert.ok(
    report.records
      .filter((item) => item.collection === 'media')
      .every((item) => item.data.rights === 'unverified'),
  );
  assert.ok(report.records.every((item) => item.blockers.includes('owner-not-resolved')));
  assert.equal(JSON.stringify(sources), before);
  assert.deepEqual(buildIdentityPlan(sources), report);
  assert.throws(
    () => buildIdentityPlan({ ...sources, mediaAudit: { ...mediaAudit, integrityPassed: false } }),
    /Media integrity evidence required/,
  );
});
