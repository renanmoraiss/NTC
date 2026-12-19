import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getPayload } from 'payload';
import config from './payload.config.ts';

const payload = await getPayload({ config });
const collection = 'foundation-probes';
const label = randomUUID();
let id: number | string | undefined;

try {
  const created = await payload.create({ collection, data: { label }, overrideAccess: true });
  id = created.id;
  const found = await payload.findByID({ collection, id, overrideAccess: true });
  assert.equal(found.label, label);

  const updated = await payload.update({
    collection,
    id,
    data: { label: label + '-updated' },
    overrideAccess: true,
  });
  assert.equal(updated.label, label + '-updated');

  await assert.rejects(payload.findByID({ collection, id, overrideAccess: false }));
  await payload.delete({ collection, id, overrideAccess: true });
  id = undefined;
  console.log('PoC aprovada: criação, leitura, atualização, bloqueio de acesso e exclusão.');
} finally {
  try {
    if (id !== undefined) await payload.delete({ collection, id, overrideAccess: true });
  } finally {
    await payload.destroy();
  }
}
