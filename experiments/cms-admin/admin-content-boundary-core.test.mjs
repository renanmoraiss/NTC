import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeMfaBoundary } from '../cms-identity/native-mfa-boundary.mts';
import { createContentCollections } from '../cms-content/content-model-core.mts';
import { composeAdminContentBoundary } from './admin-content-boundary-core.mts';

const pt = Object.freeze({ fixture: 'Português' });
function boundary() {
  const identity = createNativeMfaBoundary();
  return { ...identity, collections: [...identity.collections, ...createContentCollections()] };
}

test('administrative composition preserves the real closed identity and content model', async () => {
  const source = boundary();
  const result = composeAdminContentBoundary(source, pt);
  assert.equal(result.admin.disable, true);
  assert.equal(result.admin.user, 'users');
  assert.equal(result.graphQL, source.graphQL);
  assert.equal(result.collections.length, 11);
  assert.deepEqual(result.collections.map(({ slug }) => slug), source.collections.map(({ slug }) => slug));
  for (const [index, original] of source.collections.entries()) {
    const presented = result.collections[index];
    assert.equal(presented.fields, original.fields);
    assert.equal(presented.access, original.access);
    assert.equal(presented.endpoints, false);
    assert.equal(presented.admin.useAsTitle, original.admin.useAsTitle);
    for (const access of Object.values(presented.access)) assert.equal(await access(), false);
  }
  assert.equal(result.collections[0].auth, source.collections[0].auth);
});

test('Portuguese locale and branding remain presentation metadata without changing the source', () => {
  const source = boundary();
  const before = JSON.stringify(source);
  const result = composeAdminContentBoundary(source, pt);
  assert.deepEqual(result.i18n, { fallbackLanguage: 'pt', supportedLanguages: { pt } });
  assert.equal(result.i18n.supportedLanguages.pt, pt);
  assert.deepEqual(result.admin.meta, { titleSuffix: ' | NTC / UNIFEI' });
  assert.deepEqual(result.admin.importMap, { autoGenerate: false });
  assert.equal(result.collections[0].admin.group, 'Administração');
  assert.equal(result.collections[1].admin.group, 'Conteúdo editorial');
  result.collections[1].admin.defaultColumns.pop();
  assert.deepEqual(composeAdminContentBoundary(source, pt).collections[1].admin.defaultColumns, ['title', 'kind', 'updatedAt']);
  assert.equal(JSON.stringify(source), before);
});
