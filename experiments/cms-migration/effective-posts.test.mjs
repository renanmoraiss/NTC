import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { extractPostArticle, postExcerpt } from '../../web/src/lib/post-article.ts';
import { reviewEffectivePosts } from './effective-posts.mjs';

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
      element('div', {}, [
        element('img', { src: '/images/content/test.jpg', alt: '' }, []),
        text('Metadado de cabeçalho'),
      ]),
      element('div', {}, body),
      element('div', {}, [text('Comentário antigo')]),
    ]),
  ],
});
const manifest = [{ filename: 'web/public/images/content/test.jpg' }];
const review = (page) => reviewEffectivePosts({ pages: [page] }, manifest).posts[0];
function at(page, path) {
  return path.split('/').reduce((value, part) => value[part], page);
}

test('capa separada do corpo e rastreabilidade dos nós originais', () => {
  const page = fixture([element('p', {}, [text('Corpo editorial')])]);
  const before = JSON.stringify(page);
  const result = review(page);
  assert.equal(result.status, 'recognized');
  assert.equal(result.readyForImport, false);
  assert.deepEqual(result.cover.sourceRoots, ['nodes/0/children/0/children/0']);
  assert.deepEqual(result.body.sourceRoots, ['nodes/0/children/1/children/0']);
  assert.equal(result.body.review.blocks[0].data.runs[0].text, 'Corpo editorial');
  assert.equal(result.presentation.category, 'Eventos');
  assert.equal(result.presentation.backPath, '/eventos/');
  assert.equal(
    result.presentation.coverAlt,
    'Imagem de arquivo relacionada à publicação: Notícia de teste',
  );
  assert.equal(result.cover.review.images[0].validAlt, false);
  assert.equal(result.sourceDate, page.date);
  assert.equal(result.sourceModified, page.modified);
  assert.deepEqual(
    result.excludedTextSources.map((path) => at(page, path).text),
    ['Metadado de cabeçalho', 'Comentário antigo'],
  );
  assert.equal(JSON.stringify(page), before);
});

test('registro fotográfico não importa metadados como corpo', () => {
  const result = review(fixture([element('p', {}, [text('Category: Eventos')])]));
  assert.deepEqual(result.body.sourceRoots, []);
  assert.deepEqual(result.body.review.blocks, []);
  assert.equal(result.presentation.excerpt, 'Registro fotográfico do NTC.');
  assert.equal(
    result.presentation.archiveNote,
    'Esta publicação contém apenas o registro fotográfico original.',
  );
  assert.equal(result.excludedTextSources.length, 3);
});

test('estrutura desconhecida permanece não resolvida, sem fallback para HTML bruto', () => {
  const page = fixture([text('Texto')]);
  page.nodes[0].attrs.id = 'outro-id';
  const result = review(page);
  assert.equal(result.status, 'unrecognized');
  assert.equal(result.readyForImport, false);
  assert.equal(result.unresolvedTextSources.length, 3);
  assert.equal(Object.hasOwn(result, 'body'), false);
});

test('slugs duplicados recusados e formulários históricos separados', () => {
  const page = fixture([text('Texto')]);
  page.forms = [{ id: 'historico', kind: 'comments' }];
  assert.deepEqual(review(page).formSources, ['forms/0']);
  assert.deepEqual(review(page).issues, ['historical-forms-review']);
  assert.throws(() => reviewEffectivePosts({ pages: [page, page] }, manifest), /Duplicate/);
});

test('18 notícias reais usam o extrator do site e referências originais exatas', () => {
  const root = new URL('../../', import.meta.url);
  const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const catalog = read('web/src/data/site-content.json');
  const assets = read('web/tests/fixtures/asset-manifest.json');
  const before = JSON.stringify(catalog);
  const result = reviewEffectivePosts(catalog, assets);
  assert.equal(result.readyForImport, false);
  assert.equal(result.posts.length, 18);
  assert.equal(result.posts.filter((post) => post.cover).length, 18);
  assert.equal(result.posts.filter((post) => post.presentation?.archiveNote).length, 1);
  for (const post of result.posts) {
    const page = catalog.pages.find((item) => item.slug === post.slug);
    const article = extractPostArticle(page);
    assert.equal(post.status, 'recognized');
    assert.equal(post.readyForImport, false);
    assert.equal(post.presentation.excerpt, postExcerpt(page));
    assert.equal(at(page, post.cover.sourceRoots[0]), article.image);
    assert.equal(post.body.sourceRoots.length, article.body.length);
    post.body.sourceRoots.forEach((path, index) =>
      assert.equal(at(page, path), article.body[index]),
    );
    const paths = [post.cover, post.body].flatMap((part) =>
      part.review.coverage.map((leaf) => {
        const [, index, ...tail] = leaf.source.split('/');
        return [part.sourceRoots[Number(index)], ...tail].join('/');
      }),
    );
    assert.ok(post.excludedTextSources.every((path) => !paths.includes(path)));
    assert.equal(new Set(paths).size, paths.length);
    assert.equal(post.sourceDate, page.date);
    assert.deepEqual(post.categorySlugs, page.categorySlugs);
  }
  assert.equal(JSON.stringify(catalog), before);
  assert.deepEqual(reviewEffectivePosts(catalog, assets), result);
});
