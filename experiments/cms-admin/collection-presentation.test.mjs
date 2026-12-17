import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  listAdminCollectionPresentation,
  withAdminCollectionPresentation,
} from './collection-presentation.mts';

const sources = [
  ['../cms-content/content-model.mts', 'content-model.mts'],
  ['../cms-content/editorial-routes.mts', 'editorial-routes.mts'],
  ['../cms-identity/native-mfa-boundary.mts', 'native-mfa-boundary.mts'],
  ['../cms-identity/native-identity-boundary.mts', 'native-identity-boundary.mts'],
  ['../cms-identity/native-access-policy.mts', 'native-access-policy.mts'],
];

test('organiza o modelo real sem modificar sua fronteira de segurança', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ntc-admin-presentation-'));
  try {
    for (const [source, destination] of sources) {
      await copyFile(new URL(source, import.meta.url), join(directory, destination));
    }
    const { createContentBoundary } = await import(
      pathToFileURL(join(directory, 'content-model.mts')).href
    );
    const boundary = createContentBoundary();
    // Exercitar a dependência real também na montagem temporária do painel.
    const slug = boundary.collections.find((collection) => collection.slug === 'entries')
      .fields.find((field) => field.name === 'slug');
    assert.equal(slug.validate('quem-somos'), true);
    for (const reserved of ['880-2', 'como-solicitar-servicos', 'gestao-da-qualidade', 'author', 'images']) {
      assert.notEqual(slug.validate(reserved), true, reserved);
    }
    const result = boundary.collections.map(withAdminCollectionPresentation);
    assert.equal(result.length, 11);
    const navigation = listAdminCollectionPresentation(true);
    assert.deepEqual(
      navigation.map(({ slug }) => slug).sort(),
      result.map(({ slug }) => slug).sort(),
    );
    for (const item of navigation) {
      const collection = result.find(({ slug }) => slug === item.slug);
      assert.deepEqual(item, {
        slug: collection.slug,
        group: collection.admin.group,
        columns: collection.admin.defaultColumns,
      });
    }
    const expectedGroups = [
      'Administração',
      'Conteúdo editorial',
      'Conteúdo editorial',
      'Pesquisa e infraestrutura',
      'Pesquisa e infraestrutura',
      'Institucional',
      'Pesquisa e infraestrutura',
      'Institucional',
      'Pesquisa e infraestrutura',
      'Pesquisa e infraestrutura',
      'Conteúdo editorial',
    ];
    assert.deepEqual(
      result.map(({ admin }) => admin.group),
      expectedGroups,
    );
    assert.equal(boundary.admin.disable, true);
    assert.equal(boundary.graphQL.disable, true);
    for (const [index, original] of boundary.collections.entries()) {
      const presented = result[index];
      const { admin, ...rest } = presented;
      const { admin: originalAdmin, ...originalRest } = original;
      assert.deepEqual(rest, originalRest);
      assert.equal(admin.useAsTitle, originalAdmin.useAsTitle);
      assert.equal(Object.hasOwn(originalAdmin, 'group'), false);
      assert.equal(Object.hasOwn(originalAdmin, 'defaultColumns'), false);
      const fields = new Set(original.fields.map(({ name }) => name));
      // Campos nativos do Payload em todas as coleções; email é nativo de users.
      fields.add('updatedAt');
      if (original.slug === 'users') fields.add('email');
      assert.ok(admin.defaultColumns.every((column) => fields.has(column)));
      for (const access of Object.values(presented.access)) {
        assert.equal(await access({ req: { user: { role: 'administrator' } } }), false);
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('não modifica coleções desconhecidas nem metadados de entrada', () => {
  for (const slug of ['foundation-probes', 'constructor', '__proto__']) {
    const unknown = { slug, admin: { hidden: true } };
    assert.equal(withAdminCollectionPresentation(unknown), unknown);
  }
  const known = Object.freeze({
    slug: 'entries',
    admin: Object.freeze({ hidden: true, useAsTitle: 'title' }),
  });
  const first = withAdminCollectionPresentation(known);
  assert.equal(first.admin.hidden, true);
  first.admin.defaultColumns.pop();
  assert.deepEqual(withAdminCollectionPresentation(known).admin.defaultColumns, [
    'title',
    'kind',
    'updatedAt',
  ]);
});

test('substitui grupo e colunas da coleção conhecida e preserva os demais metadados', () => {
  const entries = {
    slug: 'entries',
    admin: { group: false, defaultColumns: ['slug'], hidden: true },
  };
  assert.deepEqual(withAdminCollectionPresentation(entries).admin, {
    group: 'Conteúdo editorial',
    defaultColumns: ['title', 'kind', 'updatedAt'],
    hidden: true,
  });
  assert.deepEqual(entries.admin, { group: false, defaultColumns: ['slug'], hidden: true });
  assert.deepEqual(withAdminCollectionPresentation({ slug: 'users' }).admin, {
    group: 'Administração',
    defaultColumns: ['email', 'role', 'status'],
  });
});

test('projeção de navegação exclui usuários por padrão e não compartilha arrays', () => {
  const restricted = listAdminCollectionPresentation();
  assert.equal(restricted.length, 10);
  assert.ok(!restricted.some(({ slug }) => slug === 'users'));
  assert.deepEqual(listAdminCollectionPresentation('true'), restricted);
  const full = listAdminCollectionPresentation(true);
  assert.equal(full.length, 11);
  assert.equal(full.filter(({ slug }) => slug === 'users').length, 1);
  full[0].columns.pop();
  assert.deepEqual(listAdminCollectionPresentation(), restricted);
  for (const item of restricted) {
    assert.deepEqual(Object.keys(item).sort(), ['columns', 'group', 'slug']);
  }
});
