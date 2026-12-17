import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeMfaBoundary } from '../cms-identity/native-mfa-boundary.mts';
import { composeContentBoundary } from '../cms-content/content-model.mts';
import { composeAdminContentBoundary } from './admin-content-boundary-core.mts';
import { createAdminContentAdapter } from './admin-content-boundary.mts';

const pt = Object.freeze({ fixture: 'Português' });
const createContent = () => composeContentBoundary(createNativeMfaBoundary());

test('administrative adapter preserves the closed model and original presentation', () => {
  const source = createContent();
  const create = createAdminContentAdapter(() => source, pt);
  const result = create();
  assert.deepEqual(result, composeAdminContentBoundary(source, pt));
  assert.equal(result.i18n.supportedLanguages.pt, pt);
  assert.equal(result.admin.disable, true);
  assert.equal(result.graphQL.disable, true);
  assert.equal(result.collections.length, 11);
  for (const [index, collection] of result.collections.entries()) {
    assert.equal(collection.endpoints, false);
    assert.equal(collection.access, source.collections[index].access);
    assert.equal(collection.fields, source.collections[index].fields);
    for (const deny of Object.values(collection.access)) assert.equal(deny(), false);
  }
});

test('each administrative build obtains a new model and preserves translation binding', () => {
  let builds = 0;
  const create = createAdminContentAdapter(() => {
    builds += 1;
    return createContent();
  }, pt);
  assert.equal(builds, 0);
  const first = create();
  first.collections[1].admin.defaultColumns.pop();
  first.collections[1].fields[0].required = false;
  const second = create();
  assert.equal(builds, 2);
  assert.equal(second.i18n.supportedLanguages.pt, pt);
  assert.deepEqual(second.collections[1].admin.defaultColumns, ['title', 'kind', 'updatedAt']);
  assert.equal(second.collections[1].fields[0].required, true);
});

test('model factory failure propagates without returning a presentation', () => {
  const failure = new Error('fixture unavailable');
  const create = createAdminContentAdapter(() => { throw failure; }, pt);
  assert.throws(create, (error) => error === failure);
});
