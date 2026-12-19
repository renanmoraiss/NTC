import assert from 'node:assert/strict';
import { getPayload } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';

const [stage] = process.argv.slice(2);
const label = process.env.NTC_CMS_PERSISTENCE_LABEL;
if (
  process.argv.length !== 3 ||
  (stage !== 'create' && stage !== 'update' && stage !== 'delete') ||
  !label ||
  !isPersistenceFixtureAllowed()
) {
  throw new Error('Teste de persistência exclusivo do CI hospedado.');
}
readProbeEnvironment();
const { default: config } = await import('./payload.config.ts');
const payload = await getPayload({ config });
const collection = 'foundation-probes';
const denied = (error: unknown): boolean =>
  error !== null &&
  typeof error === 'object' &&
  'status' in error &&
  (error.status === 403 || error.status === 404);

async function find(expected: string) {
  const result = await payload.find({
    collection,
    where: { label: { equals: expected } },
    limit: 2,
    overrideAccess: true,
  });
  assert.equal(result.totalDocs, 1);
  const [document] = result.docs;
  assert.ok(document);
  assert.equal(document.label, expected);
  return document;
}

try {
  if (stage === 'create') {
    await assert.rejects(
      payload.create({ collection, data: { label }, overrideAccess: false }),
      denied,
    );
    await payload.create({ collection, data: { label }, overrideAccess: true });
    await find(label);
  } else if (stage === 'update') {
    const { id } = await find(label);
    await assert.rejects(payload.findByID({ collection, id, overrideAccess: false }), denied);
    await assert.rejects(
      payload.update({ collection, id, data: { label: 'forbidden' }, overrideAccess: false }),
      denied,
    );
    await assert.rejects(payload.delete({ collection, id, overrideAccess: false }), denied);
    await find(label);
    const updated = await payload.update({
      collection,
      id,
      data: { label: label + '-updated' },
      overrideAccess: true,
    });
    assert.equal(updated.id, id);
    assert.equal(updated.label, label + '-updated');
  } else {
    const { id } = await find(label + '-updated');
    await payload.delete({ collection, id, overrideAccess: true });
    const result = await payload.find({ collection, limit: 2, overrideAccess: true });
    assert.equal(result.totalDocs, 0);
  }
} finally {
  await payload.destroy();
}
console.log('OK: etapa de persistência ' + stage + ' concluída em processo independente.');
