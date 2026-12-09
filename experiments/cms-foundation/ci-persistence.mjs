import assert from 'node:assert/strict';
import { getPayload } from 'payload';
import { readProbeEnvironment } from './environment.mjs';

const [stage] = process.argv.slice(2);
const label = process.env.NTC_CMS_PERSISTENCE_LABEL;
if (
  process.argv.length !== 3 ||
  !['create', 'update', 'delete'].includes(stage) ||
  process.env.CI !== 'true' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.RUNNER_OS !== 'Linux' ||
  process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
  process.env.VERCEL ||
  !/^ci-[a-f0-9]{32}$/.test(label ?? '')
) {
  throw new Error('Teste de persistência exclusivo do CI hospedado.');
}
readProbeEnvironment();
const { default: config } = await import('./payload.config.js');
const payload = await getPayload({ config });
const collection = 'foundation-probes';
const denied = (error) => error?.status === 403 || error?.status === 404;

async function find(expected) {
  const result = await payload.find({
    collection,
    where: { label: { equals: expected } },
    limit: 2,
    overrideAccess: true,
  });
  assert.equal(result.totalDocs, 1);
  assert.equal(result.docs[0].label, expected);
  return result.docs[0];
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
