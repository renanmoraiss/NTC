import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewEffectivePostsCore } from './effective-posts-core.mts';
import { reviewEffectivePosts } from './effective-posts.mjs';
import { reviewEffectivePosts as typedReview } from './effective-posts.mts';

const element = (tag, attrs, children) => ({ type: 'element', tag, attrs, children });
const text = (value) => ({ type: 'text', text: value });
const fixture = (body) => ({
  slug: 'fixture',
  title: 'Notícia de teste',
  kind: 'post',
  localPath: '/fixture/',
  date: '2020-01-01T12:00:00',
  modified: '2020-02-01T12:00:00',
  categorySlugs: ['eventos'],
  forms: [],
  nodes: [
    element('article', { id: 'fixture--post-1' }, [
      element('div', {}, [element('img', { src: '/images/content/test.jpg', alt: '' }, [])]),
      element('div', {}, body),
      element('div', {}, [text('Comentário antigo')]),
    ]),
  ],
});
const manifest = [{ filename: 'web/public/images/content/test.jpg' }];
const review = (page) => reviewEffectivePosts({ pages: [page] }, manifest).posts[0];

test('keeps cover, article body and excluded historical text separate', () => {
  const page = fixture([element('p', {}, [text('Corpo editorial')])]);
  const before = structuredClone(page);
  const result = review(page);
  assert.equal(result.status, 'recognized');
  assert.deepEqual(result.cover.sourceRoots, ['nodes/0/children/0/children/0']);
  assert.deepEqual(result.body.sourceRoots, ['nodes/0/children/1/children/0']);
  assert.equal(result.body.review.blocks[0].data.runs[0].text, 'Corpo editorial');
  assert.deepEqual(result.excludedTextSources, ['nodes/0/children/2/children/0']);
  assert.equal(result.presentation.excerpt, 'Corpo editorial');
  assert.equal(result.readyForImport, false);
  assert.deepEqual(page, before);
});

test('keeps unrecognized and photographic posts distinct', () => {
  const page = fixture([text('Category: Eventos')]);
  assert.deepEqual(review(page).body.sourceRoots, []);
  assert.equal(review(page).presentation.excerpt, 'Registro fotográfico do NTC.');
  page.nodes[0].attrs.id = 'unrecognized';
  const result = review(page);
  assert.equal(result.status, 'unrecognized');
  assert.equal(Object.hasOwn(result, 'body'), false);
  assert.equal(result.unresolvedTextSources.length, 2);
});

test('rejects duplicate slugs and foreign or overlapping selected nodes', () => {
  const page = fixture([text('Corpo')]);
  const catalog = { pages: [page] };
  const build = (extract) => reviewEffectivePostsCore(catalog, manifest, extract, () => '');
  assert.throws(() => reviewEffectivePosts({ pages: [page, page] }, manifest), /Duplicate/);
  assert.throws(() => build(() => ({ body: [text('Foreign')], image: null })), /outside/);
  assert.throws(
    () => build(() => ({ body: [page.nodes[0], page.nodes[0].children[1]], image: null })),
    /Overlapping/,
  );
});

test('legacy facade exposes the typed adapter without wrapping or changing it', () => {
  assert.equal(reviewEffectivePosts, typedReview);
});
