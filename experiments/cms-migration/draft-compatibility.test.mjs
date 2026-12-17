import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDraftStructureContract } from './payload-contract-schema.mjs';
import { measureDraftCompatibility, loadDraftCompatibilityReport } from './draft-compatibility.mjs';

test('mede as 32 projeções reais com relações simuladas, sem promover ou truncar conteúdo', async (t) => {
  const report = await loadDraftCompatibilityReport();
  assert.equal(report.readyForImport, false);
  assert.equal(report.simulatedRelations, true);
  assert.equal(report.summary.entries, 32);
  assert.equal(report.summary.pages, 14);
  assert.equal(report.summary.posts, 18);
  assert.equal(new Set(report.entries.map((entry) => entry.slug)).size, 32);
  assert.ok(report.entries.every((entry) =>
    entry.bodyOnly.blocks === entry.projectedBlocks &&
    entry.withSelectedMedia.blocks === entry.projectedBlocks + entry.selectedMedia &&
    entry.withSelectedMedia.structureBytes >= entry.bodyOnly.structureBytes &&
    entry.withSelectedMedia.categories === entry.bodyOnly.categories));
  assert.equal(report.summary.rejectedBodyOnly, 0);
  assert.equal(report.summary.rejectedStructure, 0);
  assert.equal(report.summary.rejectedRequest, 0);
  assert.deepEqual(await loadDraftCompatibilityReport(), report);
  t.diagnostic(JSON.stringify(report.summary));
  for (const entry of report.entries.filter((item) => !item.withSelectedMedia.validStructure || !item.withSelectedMedia.fitsRequest))
    t.diagnostic(JSON.stringify({ slug: entry.slug, ...entry.withSelectedMedia }));
});

test('mede UTF-8 real, conserva excesso e registra mídia ausente', async () => {
  const entry = { slug: 'fixture', title: 'Medição', kind: 'page', categorySlugs: ['categoria'] };
  const block = { data: { blockType: 'paragraph', runs: [{ text: 'é'.repeat(600), format: 'plain' }] } };
  const projection = { slug: entry.slug, blocks: Array.from({ length: 15 }, () => block),
    media: [{ src: '/images/fixture.png', alt: 'Imagem', caption: null }], issues: [], references: [] };
  const catalog = { pages: [entry] };
  const pages = { pages: [projection], readyForImport: false };
  const posts = { posts: [], readyForImport: false };
  const before = JSON.stringify({ catalog, pages, posts });
  const contract = await loadDraftStructureContract();
  const report = measureDraftCompatibility(catalog, pages, posts, [], contract);
  const measured = report.entries[0];
  assert.equal(measured.bodyOnly.blocks, 15);
  assert.equal(measured.withSelectedMedia.blocks, 16);
  assert.equal(measured.withSelectedMedia.categories, 1);
  assert.equal(measured.withSelectedMedia.validStructure, false);
  assert.equal(measured.withSelectedMedia.fitsRequest, false);
  assert.deepEqual(measured.unresolvedMedia, ['/images/fixture.png']);
  assert.equal(measured.bodyOnly.maxRunChars, 600);
  assert.ok(measured.bodyOnly.structureBytes > 15 * 1200);
  assert.equal(JSON.stringify({ catalog, pages, posts }), before);
  assert.throws(() => measureDraftCompatibility(catalog, { ...pages, readyForImport: true }, posts, [], contract), /não autorizada/);
  assert.throws(() => measureDraftCompatibility(catalog, { ...pages, pages: [] }, posts, [], contract), /Projeção ausente/);
});

test('legacy facade preserves the typed compatibility report and measurement functions', async () => {
  const typed = await import('./draft-compatibility.mts');
  assert.equal(loadDraftCompatibilityReport, typed.loadDraftCompatibilityReport);
  assert.equal(measureDraftCompatibility, typed.measureDraftCompatibility);
});
