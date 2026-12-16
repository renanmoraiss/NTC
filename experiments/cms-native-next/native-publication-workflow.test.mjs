import assert from 'node:assert/strict';
import test from 'node:test';
import { publishDraft, readPublication, withdrawPublication } from './native-publication-workflow.mts';

const actor = { id: 7, role: 'editor', status: 'active', assurance: 'mfa' };
const author = { ...actor, id: 42, role: 'author' };
const head = { id: 12, owner_id: 42, slug: 'pagina', title: 'Título', summary: null, kind: 'page', revision: 3, review_round: 1, review_state: 'approved', review_revision: 3, approval_media: [] };
const published = { ...head, published_revision: 4 };
const current = { body: [], categories: [2] };
const digest = 'a'.repeat(64);
const publish = { command: 'publish', id: 12, revision: 3, round: 1, confirmed: true };
const withdraw = { command: 'unpublish', id: 12, revision: 3, publishedRevision: 4, round: 1, confirmed: true };
function fixture(options = {}) {
  const calls = [];
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows = [];
    if (sql.includes('FOR UPDATE OF e, h, v, a')) rows = options.head ?? [published];
    if (sql.includes('INSERT INTO public._entries_v')) rows = [{ id: options.revision ?? 5 }];
    if (sql.includes('FROM public._entries_v WHERE parent_id = $1 AND id = $2')) rows = [{ ...head, id: values[1], status: values[1] === 4 ? 'published' : 'draft', latest: values[1] === 4, published_at: values[1] === 4 ? new Date() : null, cover: null, source_date: null, source_modified: null }];
    if (sql.includes('LEFT JOIN ntc_security.publication_withdrawals')) rows = options.receipt ?? [{ round: 1, approved_revision: 3, published_revision: 4, digest_profile: 'ntc-publication-jsonb-v1', digest, dependencies: { categories: [2], media: [] }, reopened_revision: null }];
    if (sql.startsWith('SELECT encode')) rows = [{ digest }];
    const rowCount = sql.startsWith('SELECT') ? rows.length : options.fail && sql.includes(options.fail) ? 0 : 1;
    return { rows, rowCount };
  } };
  const deps = {
    async currentDraftStructure(c, id, rev) { assert.equal(c, client); assert.deepEqual([id, rev], [12, 4]); calls.push({ step: 'current' }); return current; },
    async readDraftStructure(c, rev, version) { assert.equal(c, client); assert.equal(version, true); calls.push({ step: 'read', rev }); return options.previous ?? current; },
    async referencesAllowed(c, owner, structure) { assert.equal(c, client); assert.equal(owner, 42); assert.equal(structure, current); calls.push({ step: 'refs' }); return options.refs ?? true; },
    async publicationMedia(c, owner, structure) { assert.equal(c, client); assert.equal(owner, 42); assert.equal(structure, current); calls.push({ step: 'media' }); return Object.hasOwn(options, 'media') ? options.media : []; },
    async writeDraftStructure(c, id, rev, structure) { assert.equal(c, client); assert.deepEqual([id, rev], [12, options.revision ?? 5]); assert.equal(structure, current); calls.push({ step: 'write' }); },
  };
  return { client, deps, calls };
}
const writes = f => f.calls.filter(c => /^(INSERT|UPDATE|DELETE)/.test(c.sql ?? ''));

test('plano de publicação não grava e recusa aprovação, rodada ou mídias divergentes', async () => {
  const f = fixture();
  assert.deepEqual(await publishDraft(f.client, actor, head, current, { command: 'publish-check', slug: 'pagina' }, f.deps), { status: 200, body: { id: 12, revision: 3, round: 1, slug: 'pagina' } });
  assert.equal(writes(f).length, 0);
  for (const row of [{ ...head, review_state: 'submitted' }, { ...head, review_revision: 2 }, { ...head, approval_media: null }, { ...head, slug: 'admin' }]) assert.equal((await publishDraft(f.client, actor, row, current, publish, f.deps)).status, 409);
  assert.equal((await publishDraft(f.client, actor, head, current, { ...publish, round: 2 }, f.deps)).status, 409);
  const blocked = fixture({ media: null });
  assert.equal((await publishDraft(blocked.client, actor, head, current, publish, blocked.deps)).status, 409);
  assert.equal(writes(f).length + writes(blocked).length, 0);
});

test('publicação grava versão, estrutura, marcador, recibo e auditoria no mesmo cliente', async () => {
  const f = fixture();
  const result = await publishDraft(f.client, actor, head, current, publish, f.deps);
  assert.equal(result.body.publishedRevision, 5);
  assert.equal(result.body.status, 'published');
  const log = f.calls.map(c => c.sql ?? c.step);
  assert.match(log[1], /SET _status = 'published'/);
  assert.match(log[2], /SET latest = false/);
  assert.match(log[3], /INSERT INTO public._entries_v/);
  assert.equal(log[4], 'write');
  assert.match(log[5], /SET published_revision =/);
  assert.match(log[6], /INSERT INTO ntc_security.publication_receipts/);
  assert.match(log[7], /DELETE FROM public._entries_v/);
  assert.deepEqual(f.calls[8].values.slice(1), ['content.publish', 'accepted', 7, 12]);
});

test('falhas de versão, marcador, recibo ou auditoria propagam para rollback do chamador', async () => {
  const old = fixture({ revision: 3 });
  await assert.rejects(publishDraft(old.client, actor, head, current, publish, old.deps), /Versão publicada/);
  for (const fail of ['SET published_revision =', 'INSERT INTO ntc_security.publication_receipts', 'INSERT INTO ntc_security.events']) {
    const f = fixture({ fail });
    await assert.rejects(publishDraft(f.client, actor, head, current, publish, f.deps), /não confirmad/);
  }
});

test('leitura administrativa requer proprietário, estrutura, referências e prova verificada', async () => {
  const f = fixture();
  assert.deepEqual(await readPublication(f.client, author, 'pagina', f.deps), { status: 200, body: { id: 12, slug: 'pagina', revision: 3, round: 1, publishedRevision: 4, status: 'published' } });
  assert.match(f.calls[0].sql, /FOR UPDATE OF e, h, v, a/);
  assert.deepEqual(f.calls[0].values, ['pagina']);
  for (const options of [{ refs: false }, { media: null }, { receipt: [] }, { previous: { body: [], categories: [] } }]) {
    const blocked = fixture(options);
    assert.equal((await readPublication(blocked.client, author, 'pagina', blocked.deps)).status, 404);
    assert.equal(writes(blocked).length, 0);
  }
  const other = fixture();
  assert.equal((await readPublication(other.client, { ...author, id: 43 }, 'pagina', other.deps)).status, 404);
  assert.equal(other.calls.length, 1);
});

test('retirada exige revisor e revisão atual; não depende das mídias nem altera plano', async () => {
  const f = fixture({ media: null, refs: false });
  assert.equal((await withdrawPublication(f.client, author, withdraw, f.deps)).status, 404);
  assert.equal(f.calls.length, 0);
  const plan = await withdrawPublication(f.client, actor, { command: 'unpublish-check', slug: 'pagina' }, f.deps);
  assert.equal(plan.body.publishedRevision, 4);
  assert.equal((await withdrawPublication(f.client, actor, { ...withdraw, publishedRevision: 5 }, f.deps)).status, 409);
  assert.equal(writes(f).length, 0);
  const result = await withdrawPublication(f.client, actor, withdraw, f.deps);
  assert.deepEqual(result.body, { id: 12, slug: 'pagina', revision: 5, withdrawnRevision: 4, round: 1, status: 'draft' });
  assert.equal(f.calls.some(c => c.step === 'refs' || c.step === 'media'), false);
  assert.deepEqual(f.calls.find(c => c.sql?.includes('INSERT INTO ntc_security.publication_withdrawals')).values, [12, 1, 4, 5, 7]);
  assert.deepEqual(f.calls.at(-1).values.slice(1), ['content.unpublish', 'accepted', 7, 12]);
});

test('retirada legada sem recibo é permitida; cabeçalho ou estrutura incompatíveis não gravam', async () => {
  const legacy = fixture({ fail: 'INSERT INTO ntc_security.publication_withdrawals' });
  assert.equal((await withdrawPublication(legacy.client, actor, withdraw, legacy.deps)).status, 200);
  const wrong = fixture({ head: [{ ...published, published_revision: 3 }] });
  await assert.rejects(withdrawPublication(wrong.client, actor, withdraw, wrong.deps), /Publicação incompatível/);
  assert.equal(writes(wrong).length, 0);
  const different = fixture({ previous: { body: [], categories: [] } });
  assert.equal((await withdrawPublication(different.client, actor, withdraw, different.deps)).status, 409);
  assert.equal(writes(different).length, 0);
});
