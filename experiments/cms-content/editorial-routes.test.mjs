import assert from 'node:assert/strict';
import test from 'node:test';
import { editorialAliases, fixedApplicationPaths, validContentSlug, validEditorialSlug, editorialPath } from './editorial-routes.mts';

test('contrato TypeScript aceita apenas slugs válidos sem coerção de entrada', () => {
  for (const value of [null, undefined, 123, {}, [], true, new String('pagina'), ' página', 'pagina ', 'UPPER', 'a/b', '', 'a'.repeat(161)]) {
    assert.equal(validContentSlug(value), false);
    assert.equal(validEditorialSlug(value), false);
    assert.throws(() => editorialPath(value), /Slug editorial inválido ou reservado/);
  }
  for (const value of ['quem-somos', 'noticia-2026', 'a'.repeat(160)]) {
    assert.equal(validContentSlug(value), true);
    assert.equal(validEditorialSlug(value), true);
    assert.equal(editorialPath(value), '/' + value + '/');
  }
});

test('preserva aliases, caminhos fixos e namespaces reservados', () => {
  assert.ok(Object.isFrozen(editorialAliases));
  assert.ok(Object.isFrozen(fixedApplicationPaths));
  for (const slug of [...Object.keys(editorialAliases),
    ...fixedApplicationPaths.filter((path) => path !== '/').map((path) => path.slice(1, -1)),
    'admin', 'api', 'author', 'category', 'equipe', 'feed', 'home', 'images', 'laboratorios', 'search', 'sitemap', 'tag']) {
    assert.equal(validContentSlug(slug), true);
    assert.equal(validEditorialSlug(slug), false);
    assert.throws(() => editorialPath(slug), /Slug editorial inválido ou reservado/);
  }
});
