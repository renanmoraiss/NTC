import assert from 'node:assert/strict';
import test from 'node:test';
import * as contract from '../cms-native-next/native-draft-structure-contract.mts';
import { measureDraftCompatibility } from './draft-compatibility-core.mts';

const page = { slug: 'fixture', title: 'Medição', kind: 'page', categorySlugs: ['categoria'] };
const paragraph = (text) => ({ data: { blockType: 'paragraph', runs: [{ text, format: 'plain' }] } });
const fixture = () => ({
  catalog: { pages: [page] },
  pages: { readyForImport: false, pages: [{ slug: page.slug, blocks: [paragraph('Texto')],
    media: [], issues: [], references: [] }] },
  posts: { readyForImport: false, posts: [] },
  manifest: [],
});
const measure = ({ catalog, pages, posts, manifest }) =>
  measureDraftCompatibility(catalog, pages, posts, manifest, contract);

test('UTF-8 sizing preserves excess and unresolved media without mutating inputs', () => {
  const f = fixture();
  f.pages.pages[0].blocks = Array.from({ length: 15 }, () => paragraph('é'.repeat(600)));
  f.pages.pages[0].media = [{ src: '/images/fixture.png', alt: 'Imagem', caption: null }];
  const before = JSON.stringify(f);
  const report = measure(f);
  const entry = report.entries[0];
  assert.equal(report.readyForImport, false);
  assert.equal(report.simulatedRelations, true);
  assert.equal(entry.bodyOnly.blocks, 15);
  assert.equal(entry.withSelectedMedia.blocks, 16);
  assert.equal(entry.withSelectedMedia.categories, 1);
  assert.equal(entry.withSelectedMedia.validStructure, false);
  assert.equal(entry.withSelectedMedia.fitsRequest, false);
  assert.deepEqual(entry.unresolvedMedia, ['/images/fixture.png']);
  assert.equal(entry.bodyOnly.maxRunChars, 600);
  assert.ok(entry.bodyOnly.structureBytes > 15 * 1200);
  assert.equal(JSON.stringify(f), before);
  assert.deepEqual(measure(f), report);
});

test('page and post measurements preserve semantic blocks, media and symbolic IDs', () => {
  const f = fixture();
  f.catalog.pages.push({ slug: 'post', title: 'Notícia', kind: 'post', categorySlugs: ['categoria'] });
  f.pages.pages[0].media = [{ src: '/images/a.png', alt: 'A', caption: null }];
  f.posts.posts.push({ slug: 'post', body: { review: { blocks: [
    { data: { blockType: 'heading', level: 'h2', text: 'Título' } },
    { data: { blockType: 'list', style: 'ordered', items: [{ runs: [{ text: 'Item', format: 'strong' }] }] } },
    { data: { blockType: 'image', alt: 'A' }, mediaRef: '/images/a.png' },
  ] } }, cover: { review: { images: [{ original: '/images/a.png' }] } },
  presentation: { coverAlt: 'A', excerpt: 'Resumo' }, excludedTextSources: ['deferred'] });
  f.manifest.push({ filename: 'web/public/images/a.png' });
  const report = measure(f);
  assert.equal(report.summary.entries, 2);
  assert.equal(report.summary.pages, 1);
  assert.equal(report.summary.posts, 1);
  assert.equal(report.summary.rejectedStructure, 0);
  const post = report.entries[1];
  assert.equal(post.withSelectedMedia.blocks, 4);
  assert.equal(post.withSelectedMedia.images, 2);
  assert.equal(post.withSelectedMedia.maxListItems, 1);
  assert.equal(post.deferredReferences, 1);
  assert.deepEqual(post.unresolvedMedia, []);
  const expected = { body: [
    { blockType: 'heading', level: 'h2', text: 'Título' },
    { blockType: 'list', style: 'ordered', items: [{ runs: [{ text: 'Item', format: 'strong', href: '' }] }] },
    { blockType: 'image', media: 2147483647, alt: 'A', caption: '' },
    { blockType: 'image', media: 2147483647, alt: 'A', caption: '' },
  ], categories: [2147483647] };
  assert.equal(post.withSelectedMedia.structureBytes, contract.draftJsonBytes(expected));
  assert.equal(post.withSelectedMedia.createBytes, contract.draftJsonBytes({
    command: 'create', slug: 'post', kind: 'post', title: 'Notícia', summary: 'Resumo', ...expected,
  }));
});

test('missing, duplicated or authorized projections fail closed', () => {
  const f = fixture();
  assert.throws(() => measure({ ...f, pages: { ...f.pages, readyForImport: true } }), /não autorizada/);
  assert.throws(() => measure({ ...f, pages: { ...f.pages, pages: [] } }), /Projeção ausente/);
  assert.throws(() => measure({ ...f, pages: { ...f.pages, pages: [f.pages.pages[0], f.pages.pages[0]] } }), /Cobertura/);
  assert.throws(() => measure({ ...f, catalog: { pages: [page, page] } }), /Entrada duplicada/);
  assert.throws(() => measure({ ...f, catalog: { pages: [{ ...page, kind: 'post' }] }, pages: { ...f.pages, pages: [] }, posts: { readyForImport: false, posts: [{ slug: page.slug }] } }), /Corpo não reconhecido/);
});
