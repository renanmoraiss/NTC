import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createContentBoundary,
  createContentCollections,
  editorialPath,
  validContentLink,
  validContentSlug,
} from './content-model.mjs';

test('páginas e notícias compartilham identificador de rota sem mudar URL', () => {
  assert.equal(editorialPath('lorem-05'), '/lorem-05/');
  assert.equal(editorialPath('quem-somos'), '/quem-somos/');
  assert.equal(editorialPath('a'.repeat(160)), '/' + 'a'.repeat(160) + '/');
  const reserved = ['admin', 'api', 'contato', 'category', 'home', 'tag', 'busca', 'equipe'];
  for (const value of [...reserved, '1267', 'em-breve', 'laboratorios', '880-2', 'como-solicitar-servicos', 'gestao-da-qualidade']) {
    assert.throws(() => editorialPath(value));
  }
});

test('identificador não admite normalização implícita, traversal ou separadores', () => {
  for (const value of [
    null,
    '',
    'a'.repeat(161),
    'a\n',
    'a--b',
    '-a',
    'a-',
    'A',
    'notícia',
    'a/b',
    '../a',
    'a%2fb',
    'a b',
  ]) {
    assert.equal(validContentSlug(value), false);
  }
});

test('links aceitam destinos locais e HTTPS, sem acesso a rede', () => {
  for (const value of ['/', '/quem-somos/', '/a/b/#section', 'https://example.invalid/a']) {
    assert.equal(validContentLink(value), true);
  }
  for (const value of [
    null,
    '',
    '//example.invalid',
    '/a/../b',
    '/a%2fb',
    '/a\\b',
    '/a\n',
    'javascript:alert(1)',
    'data:text/html,test',
    'http://example.invalid',
    'https://user:pass@example.invalid',
    'https://example.invalid/a b',
    'https://',
    'https:///example.invalid',
  ]) {
    assert.equal(validContentLink(value), false);
  }
});

test('modelo conserva uma única identidade nativa e dez coleções de conteúdo', () => {
  const config = createContentBoundary();
  const slugs = config.collections.map((collection) => collection.slug);
  assert.deepEqual(slugs, [
    'users',
    'entries',
    'categories',
    'laboratories',
    'equipment',
    'people',
    'publications',
    'partners',
    'projects',
    'services',
    'media',
  ]);
  assert.deepEqual(
    config.collections.filter((collection) => collection.auth).map((collection) => collection.slug),
    ['users'],
  );
  assert.equal(config.admin.disable, true);
  assert.equal(config.graphQL.disable, true);
});

test('todas as coleções permanecem fechadas, com autoria protegida e versões', async () => {
  const req = {
    user: { id: 1, role: 'administrator', status: 'active', assurance: 'mfa' },
  };
  for (const collection of createContentCollections()) {
    assert.equal(collection.endpoints, false);
    assert.equal(collection.versions.drafts, true);
    assert.equal(collection.versions.maxPerDoc, 10);
    for (const check of Object.values(collection.access)) assert.equal(await check({ req }), false);
    const owner = collection.fields.find((field) => field.name === 'owner');
    assert.equal(owner.relationTo, 'users');
    assert.equal(owner.required, true);
    for (const check of Object.values(owner.access)) assert.equal(await check({ req }), false);
    const slug = collection.fields.find((field) => field.name === 'slug');
    if (slug) {
      assert.equal(slug.unique, true);
      assert.equal(await slug.access.update({ req }), false);
    }
  }
});

test('blocos são semânticos e vínculos apontam para coleções conhecidas', () => {
  const collections = createContentCollections();
  const slugs = new Set(['users', ...collections.map((collection) => collection.slug)]);
  function visit(fields) {
    for (const field of fields) {
      assert.ok(!['json', 'code', 'richText'].includes(field.type));
      if (field.relationTo) assert.ok(slugs.has(field.relationTo));
      if (field.fields) visit(field.fields);
      for (const block of field.blocks ?? []) visit(block.fields);
    }
  }
  for (const collection of collections) visit(collection.fields);
  const entries = collections[0];
  const body = entries.fields.find((field) => field.name === 'body');
  const blockSlugs = body.blocks.map((block) => block.slug);
  assert.deepEqual(blockSlugs, ['paragraph', 'heading', 'list', 'image']);
  const media = collections.at(-1);
  assert.equal(media.upload.pasteURL, false);
  assert.equal(media.upload.disableLocalStorage, true);
  assert.deepEqual(media.upload.mimeTypes, ['image/jpeg', 'image/png', 'image/webp']);
});

test('fábricas não compartilham campos mutáveis entre configurações', () => {
  const first = createContentBoundary();
  first.collections[1].fields[0].required = false;
  first.collections.pop();
  const second = createContentBoundary();
  assert.equal(second.collections.length, 11);
  assert.equal(second.collections[1].fields[0].required, true);
});
