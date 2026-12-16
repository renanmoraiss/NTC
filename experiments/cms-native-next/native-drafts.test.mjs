import assert from 'node:assert/strict';
import test from 'node:test';
import { runDraftCommand, validDraftCommand } from './native-drafts.mts';

const author = { id: 42, role: 'author', status: 'active', assurance: 'mfa' };
const editor = { ...author, id: 7, role: 'editor' };
const head = { id: 12, owner_id: 42, slug: 'pagina', title: 'Atual', summary: '', kind: 'page', revision: 3, review_revision: null, review_round: 0, review_state: 'editing', approval_media: null };
const create = { command: 'create', slug: 'pagina', title: 'Novo', summary: '', kind: 'page' };
const update = { command: 'update', id: 12, revision: 3, title: 'Alterado', summary: 'Resumo' };
const prior = { ...head, id: 2, title: 'Anterior', summary: 'Histórico', latest: false, status: 'draft', cover: null, source_date: null, source_modified: null };
function fixture(options = {}) {
  const calls = [];
  let baseCategories = [...(options.categories ?? [])];
  const versionCategories = new Map([[3, [...baseCategories]], [2, [...(options.priorCategories ?? [])]]]);
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows;
    if (sql.includes('FOR UPDATE OF e, h, v')) rows = options.head ?? [head];
    else if (sql.startsWith('SELECT * FROM public.')) rows = [];
    else if (sql.startsWith('SELECT "order" AS _order')) {
      const version = sql.includes('public._entries_v_rels');
      const categories = version ? versionCategories.get(values[0]) ?? [] : baseCategories;
      rows = categories.map((id, i) => ({ _order: i + 1, path: version ? 'version.categories' : 'categories', categories_id: id }));
    } else if (sql.startsWith('SELECT id FROM public.categories')) rows = values[0].filter(id => !(options.blocked ?? []).includes(id)).map(id => ({ id }));
    else if (sql.includes('LIMIT 10 FOR SHARE')) rows = [{ ...head, id: 3, latest: true }, prior];
    else if (sql.includes('FROM public._entries_v WHERE parent_id = $1 AND id = $2')) rows = values[1] === 2 ? [prior] : [];
    else if (sql.includes('LEFT JOIN ntc_security.publication_withdrawals')) rows = [];
    else if (sql.startsWith('SELECT id, title, alt FROM public.media')) rows = [];
    if (rows !== undefined) return { rows, rowCount: rows.length };
    if (options.fail && sql.includes(options.fail)) return { rows: [], rowCount: 0 };
    if (sql.startsWith('INSERT INTO public.entries (')) {
      if (options.duplicate) return { rows: [], rowCount: 0 };
      return { rows: [{ id: 12, slug: values[1], title: values[2], kind: values[3], summary: values[4] }], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE public.entries SET title')) return { rows: [{ id: options.changedId ?? 12, slug: head.slug, kind: head.kind, title: values[1], summary: values[2] }], rowCount: 1 };
    if (sql.startsWith('INSERT INTO public._entries_v (')) return { rows: [{ id: options.newRevision ?? 4 }], rowCount: 1 };
    if (sql.startsWith('DELETE FROM public.entries_rels')) baseCategories = [];
    if (sql.startsWith('INSERT INTO public.entries_rels')) { baseCategories.push(values[3]); return { rows: [{ id: 101 }], rowCount: 1 }; }
    if (sql.startsWith('INSERT INTO public._entries_v_rels')) {
      const categories = versionCategories.get(values[1]) ?? [];
      categories.push(values[3]); versionCategories.set(values[1], categories);
      return { rows: [{ id: 102 }], rowCount: 1 };
    }
    if (/^(UPDATE ntc_security.draft_heads|UPDATE public._entries_v|INSERT INTO ntc_security.draft_heads|INSERT INTO ntc_security.events|DELETE FROM public.entries_|DELETE FROM public._entries_v)/.test(sql)) return { rows: [], rowCount: 1 };
    throw new Error('SQL inesperado: ' + sql);
  } };
  return { calls, client, run: (data, actor = author) => runDraftCommand(client, actor, data) };
}
const writes = f => f.calls.filter(c => /^(UPDATE|INSERT|DELETE)/.test(c.sql));
const event = f => f.calls.find(c => c.sql.includes('INSERT INTO ntc_security.events'))?.values.slice(1);

test('contrato reexportado, MFA e session-check fechado antes de SQL', async () => {
  const f = fixture();
  assert.equal(validDraftCommand(create), true);
  for (const [data, actor] of [[{ ...create, ownerId: 99 }, author], [create, { ...author, assurance: 'password' }], [create, { ...author, id: '42' }], [{ command: 'session-check' }, author]]) assert.equal(await f.run(data, actor), false);
  assert.equal(f.calls.length, 0);
});

test('criação confirma versão, relações e auditoria; duplicidade ou referência alheia não cria', async () => {
  const f = fixture();
  const result = await f.run({ ...create, body: [], categories: [2] });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, { id: 12, revision: 4, slug: 'pagina', title: 'Novo', summary: '', kind: 'page', status: 'draft', reviewState: 'editing', reviewRound: 0, reviewAllowed: false, body: [], categories: [2] });
  assert.deepEqual(event(f), ['draft.create', 'accepted', 42, 12]);
  assert.match(f.calls.find(c => c.sql.startsWith('INSERT INTO public.entries (')).sql, /ON CONFLICT \(slug\) DO NOTHING/);
  const duplicate = fixture({ duplicate: true });
  assert.equal((await duplicate.run(create)).status, 409);
  assert.equal(writes(duplicate).length, 1);
  const blocked = fixture({ blocked: [2] });
  assert.equal((await blocked.run({ ...create, body: [], categories: [2] })).status, 400);
  assert.equal(writes(blocked).length, 0);
});

test('leitura e edição verificam lock, proprietário, identidade e revisão', async () => {
  const f = fixture();
  assert.equal((await f.run({ command: 'get', slug: 'pagina' })).body.revision, 3);
  assert.match(f.calls[0].sql, /FOR UPDATE OF e, h, v/);
  assert.deepEqual(f.calls[0].values, ['pagina']);
  assert.equal((await f.run(update, { ...author, id: 43 })).status, 404);
  assert.equal((await f.run({ ...update, revision: 2 })).status, 409);
  assert.equal(writes(f).length, 0);
  const wrong = fixture({ head: [{ ...head, id: 13 }] });
  await assert.rejects(wrong.run(update), /Rascunho incompatível/);
  assert.equal(writes(wrong).length, 0);
});

test('atualização cria nova revisão, mantém referências e registra auditoria', async () => {
  const f = fixture({ categories: [2] });
  const result = await f.run(update);
  assert.equal(result.status, 200);
  assert.equal(result.body.title, update.title);
  assert.equal(result.body.revision, 4);
  assert.deepEqual(result.body.categories, [2]);
  assert.deepEqual(event(f), ['draft.update', 'accepted', 42, 12]);
  assert.ok(f.calls.some(c => c.sql.includes('OFFSET 10')));
  const wrong = fixture({ changedId: 13 });
  await assert.rejects(wrong.run(update), /Rascunho incompatível/);
  const old = fixture({ newRevision: 3 });
  await assert.rejects(old.run(update), /Revisão editorial incompatível/);
});

test('submissão respeita rodada e revisor decide com evidência; autor não decide', async () => {
  const f = fixture();
  const submit = { command: 'submit', id: 12, revision: 3, round: 0 };
  const result = await f.run(submit);
  assert.equal(result.body.reviewState, 'submitted');
  assert.equal(result.body.reviewRound, 1);
  assert.deepEqual(event(f), ['draft.submit', 'accepted', 42, 12]);
  const submitted = { ...head, review_state: 'submitted', review_round: 1, review_revision: 3 };
  for (const decision of ['approve', 'reject']) {
    const g = fixture({ head: [submitted] });
    const data = { command: 'decide', id: 12, revision: 3, round: 1, decision };
    assert.equal((await g.run(data)).status, 404);
    assert.equal(writes(g).length, 0);
    assert.equal((await g.run(data, editor)).body.reviewState, decision === 'approve' ? 'approved' : 'rejected');
    assert.deepEqual(event(g), [decision === 'approve' ? 'review.approve' : 'review.reject', 'accepted', 7, 12]);
    assert.deepEqual(g.calls.find(c => c.sql.includes('approval_media = $6::jsonb')).values.slice(-2), decision === 'approve' ? [3, '[]'] : [null, null]);
  }
});

test('devolução exige aprovação, revisor e rodada atual; plano não grava', async () => {
  const f = fixture({ head: [{ ...head, review_state: 'approved', review_round: 1, review_revision: 3, approval_media: [] }] });
  const data = { command: 'return', id: 12, revision: 3, round: 1, confirmed: true };
  assert.equal((await f.run(data)).status, 404);
  assert.equal((await f.run({ command: 'return-check', slug: 'pagina' }, editor)).body.round, 1);
  assert.equal((await f.run({ ...data, round: 2 }, editor)).status, 409);
  assert.equal(writes(f).length, 0);
  assert.equal((await f.run(data, editor)).body.reviewState, 'editing');
  assert.deepEqual(event(f), ['review.return', 'accepted', 7, 12]);
});

test('reparo revalida plano e remove somente posições indisponíveis', async () => {
  const f = fixture({ categories: [2, 99], blocked: [99] });
  const check = await f.run({ command: 'repair-check', slug: 'pagina' });
  assert.deepEqual(check.body, { id: 12, revision: 3, round: 0, positions: [], categoryPositions: [2] });
  const data = { command: 'repair', id: 12, revision: 3, round: 0, confirmed: true, positions: [], categoryPositions: [2] };
  assert.equal((await f.run({ ...data, categoryPositions: [1] })).status, 409);
  assert.equal(writes(f).length, 0);
  assert.deepEqual((await f.run(data)).body.categories, [2]);
  assert.deepEqual(event(f), ['draft.repair', 'accepted', 42, 12]);
});

test('restauração cria revisão nova sem alterar o snapshot antigo; auditoria falha fechada', async () => {
  const f = fixture({ categories: [2], priorCategories: [5] });
  const result = await f.run({ command: 'restore', id: 12, revision: 3, target: 2 });
  assert.equal(result.body.revision, 4);
  assert.equal(result.body.title, 'Anterior');
  assert.deepEqual(result.body.categories, [5]);
  assert.deepEqual(event(f), ['draft.restore', 'accepted', 42, 12]);
  const failed = fixture({ fail: 'INSERT INTO ntc_security.events' });
  await assert.rejects(failed.run(update), /Auditoria não confirmada/);
});
