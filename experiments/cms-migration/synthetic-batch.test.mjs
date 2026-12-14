import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runSyntheticBatch } from './synthetic-batch.mjs';
import { fakeBatchPayload } from './synthetic-batch-fake.mjs';

test('lote cria dez rascunhos em nove coleções, com relações ordenadas', async () => {
  const p = fakeBatchPayload();
  assert.deepEqual(await runSyntheticBatch(p, 1), { created: 10, unchanged: 0, verified: 10 });
  const rows = p.rows();
  assert.equal(new Set(rows.map((row) => row.collection)).size, 9);
  assert.ok(rows.every((row) => row._status === 'draft' && row.owner === 1));
  const get = (name) => rows.find((row) => row.slug === 'import-batch-proof-' + name);
  assert.deepEqual(get('entry').categories, [get('category-b').id, get('category-a').id]);
  assert.equal(get('service').page, get('entry').id);
  assert.deepEqual(get('lab').services, [get('service').id]);
  assert.equal(get('equipment').laboratory, get('lab').id);
  assert.deepEqual(get('publication').people, [get('person').id]);
  assert.deepEqual(get('project').partners, [get('partner').id]);
  assert.deepEqual(get('project').laboratories, [get('lab').id]);
  assert.deepEqual(get('project').people, [get('person').id]);
  assert.equal(p.calls.filter((call) => call === 'verify').length, 10);
});

test('reexecução confirma o mesmo conjunto sem novas criações', async () => {
  const p = fakeBatchPayload();
  await runSyntheticBatch(p, 1);
  const before = JSON.stringify(p.rows());
  assert.deepEqual(await runSyntheticBatch(p, 1), { created: 0, unchanged: 10, verified: 10 });
  assert.equal(JSON.stringify(p.rows()), before);
  assert.equal(p.calls.filter((call) => call === 'create').length, 10);
});

test('falha em qualquer posição reverte o lote completo', async () => {
  for (let position = 1; position <= 10; position++) {
    const p = fakeBatchPayload();
    await assert.rejects(() => runSyntheticBatch(p, 1, { failAfter: position }), /Injected/);
    assert.equal(p.rows().length, 0);
    assert.equal(p.calls.filter((call) => call === 'rollback').length, 1);
    assert.equal(p.calls.filter((call) => call === 'commit').length, 0);
  }
});

test('conflito tardio preserva dados e rollback de criações anteriores', async () => {
  const p = fakeBatchPayload();
  await runSyntheticBatch(p, 1);
  const rows = p.rows();
  rows.splice(
    rows.findIndex((row) => row.collection === 'partners'),
    1,
  );
  const project = rows.find((row) => row.collection === 'projects');
  project.description = 'Existing editorial modification';
  const before = JSON.stringify(rows);
  // The missing partner is provisionally recreated, then the existing project conflicts.
  await assert.rejects(() => runSyntheticBatch(p, 1), /conflict/);
  assert.equal(JSON.stringify(p.rows()), before);
});

test('mudança opcional, status publicado ou relação reordenada são conflitos', async () => {
  for (const mutate of [
    (rows) => {
      rows.find((row) => row.collection === 'projects').description = 'Changed';
    },
    (rows) => {
      rows.find((row) => row.collection === 'entries')._status = 'published';
    },
    (rows) => {
      rows.find((row) => row.collection === 'entries').categories.reverse();
    },
  ]) {
    const p = fakeBatchPayload();
    await runSyntheticBatch(p, 1);
    mutate(p.rows());
    const before = JSON.stringify(p.rows());
    await assert.rejects(() => runSyntheticBatch(p, 1), /conflict/);
    assert.equal(JSON.stringify(p.rows()), before);
  }
});

test('transação indisponível, owner divergente e rollback incerto impedem sucesso', async () => {
  await assert.rejects(
    () => runSyntheticBatch(fakeBatchPayload({ disabled: true }), 1),
    /Transactions required/,
  );
  const p = fakeBatchPayload();
  await assert.rejects(() => runSyntheticBatch(p, 2), /owner mismatch/);
  assert.equal(p.rows().length, 0);
  await assert.rejects(
    () => runSyntheticBatch(fakeBatchPayload({ rollbackFails: true }), 1, { failAfter: 1 }),
    /rollback not confirmed/,
  );
});

test('resposta perdida antes ou depois de commit não gera retry automático', async () => {
  for (const [mode, count] of [
    ['throw-before', 0],
    ['throw-after', 10],
  ]) {
    const p = fakeBatchPayload({ commitMode: mode });
    await assert.rejects(() => runSyntheticBatch(p, 1), /commit unknown/);
    assert.equal(p.rows().length, count);
    assert.equal(p.calls.filter((call) => call === 'begin').length, 1);
  }
});

test('commit silenciosamente revertido ou identidade substituída não retorna sucesso', async () => {
  const p = fakeBatchPayload({ commitMode: 'silent-rollback' });
  await assert.rejects(() => runSyntheticBatch(p, 1), /not independently confirmed/);
  assert.equal(p.rows().length, 0);
  const q = fakeBatchPayload();
  const find = q.find;
  q.find = async (opts) => {
    const result = await find(opts);
    if (opts.req) return result;
    return { ...result, docs: result.docs.map((doc) => ({ ...doc, id: doc.id + 1000 })) };
  };
  await assert.rejects(() => runSyntheticBatch(q, 1), /not independently confirmed/);
});

test('50 tentativas concorrentes simuladas preservam um único lote', async () => {
  const p = fakeBatchPayload();
  const results = await Promise.allSettled(
    Array.from({ length: 50 }, () => runSyntheticBatch(p, 1)),
  );
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(
    results.filter(
      (result) => result.status === 'rejected' && /commit unknown/.test(result.reason.message),
    ).length,
    49,
  );
  assert.equal(p.rows().length, 10);
  assert.deepEqual(await runSyntheticBatch(p, 1), { created: 0, unchanged: 10, verified: 10 });
});

test('identidades físicas repetidas na mesma coleção são recusadas', async () => {
  const p = fakeBatchPayload();
  const create = p.create;
  let firstId;
  p.create = async (opts) => {
    const doc = await create(opts);
    if (opts.collection !== 'categories') return doc;
    if (firstId === undefined) firstId = doc.id;
    return { ...doc, id: firstId };
  };
  await assert.rejects(() => runSyntheticBatch(p, 1), /Duplicate persisted identity/);
  assert.equal(p.rows().length, 0);
});
