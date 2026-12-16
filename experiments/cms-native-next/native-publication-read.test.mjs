import assert from 'node:assert/strict';
import test from 'node:test';
import { readPublicationHistory, readProvenance, readComparison } from './native-publication-read.mts';

const actor = { id: 42, role: 'author', status: 'active', assurance: 'mfa' };
const reviewer = { ...actor, id: 7, role: 'editor' };
const head = { id: 12, owner_id: 42, revision: 20, review_round: 1, published_revision: null, slug: 'pagina', kind: 'page', title: 'Atual', summary: null, review_state: 'editing' };
const structure = { body: [], categories: [2] };
const digest = 'a'.repeat(64);
const version = { id: 19, owner_id: 42, slug: 'pagina', kind: 'page', title: 'Anterior', summary: null, status: 'draft', published_at: null, latest: false, cover: null, source_date: null, source_modified: null };
const history = [{ id: 20, owner_id: 42, slug: 'pagina', kind: 'page', title: 'Atual', latest: true }, { ...version }];
function fixture(options = {}) {
  const calls = [];
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows = [];
    if (sql.includes('FOR UPDATE OF e, h')) rows = options.head ?? [head];
    else if (sql.includes('candidate ORDER BY')) rows = options.candidates ?? [];
    else if (sql.includes('LIMIT 10 FOR SHARE')) rows = options.history ?? history;
    else if (sql.includes('LEFT JOIN ntc_security.publication_withdrawals')) rows = options.receipts?.[values[1]] ?? [];
    else if (sql.includes('FROM public._entries_v WHERE parent_id = $1 AND id = $2')) rows = options.versions?.[values[1]] ?? [];
    else if (sql.startsWith('SELECT encode')) rows = [{ digest }];
    return { rows, rowCount: rows.length };
  } };
  const read = async (c, id, isVersion) => { assert.equal(c, client); assert.equal(isVersion, true); calls.push({ read: id }); return structure; };
  const refs = async (c, owner, s) => { assert.equal(c, client); assert.equal(owner, 42); assert.equal(s, structure); calls.push({ refs: true }); return options.refs ?? true; };
  return { calls, client, read, refs };
}

test('nega proprietário alheio e sessão sem MFA antes de ler evidências', async () => {
  for (const who of [{ ...actor, id: 43 }, { ...actor, assurance: 'password' }, null]) {
    const f = fixture();
    assert.equal((await readPublicationHistory(f.client, who, { id: 12, before: 0 }, f.read)).status, 404);
    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0].sql, /FOR UPDATE OF e, h/);
    assert.equal((await readProvenance(f.client, who, { id: 12, target: 19 }, f.read)).status, 404);
    assert.equal(f.calls.length, 2);
  }
});

test('histórico une candidatos, limita cinco e devolve somente projeção pública da prova', async () => {
  const ids = [19, 18, 17, 16, 15, 14];
  const f = fixture({ candidates: ids.map(id => ({ id, secret: 'never expose' })), head: [{ ...head, published_revision: 19 }] });
  const result = await readPublicationHistory(f.client, reviewer, { id: 12, before: 20 }, f.read);
  assert.deepEqual(result, { status: 200, body: { id: 12, docs: ids.slice(0, 5).map(id => ({ publishedRevision: id, classification: 'indeterminate', current: id === 19 })), next: 15 } });
  assert.deepEqual(f.calls[1].values, [12, 20]);
  assert.match(f.calls[1].sql, /UNION/);
  assert.match(f.calls[1].sql, /ORDER BY candidate.id DESC LIMIT 6/);
  assert.equal(f.calls.filter(c => c.sql?.includes('LEFT JOIN ntc_security.publication_withdrawals')).length, 5);
});

test('cursor inválido, candidatos repetidos ou ordem incorreta falham antes da classificação', async () => {
  for (const candidates of [[{ id: 20 }], [{ id: 18 }, { id: 18 }], [{ id: 17 }, { id: 18 }], [{ id: '19' }], Array.from({ length: 7 }, (_, i) => ({ id: 19 - i }))]) {
    const f = fixture({ candidates });
    await assert.rejects(readPublicationHistory(f.client, actor, { id: 12, before: 20 }, f.read), /Histórico de publicação/);
    assert.equal(f.calls.length, 2);
  }
  const f = fixture({ head: [{ ...head, id: 13 }] });
  await assert.rejects(readProvenance(f.client, actor, { id: 12, target: 19 }, f.read), /Histórico de publicação/);
});

test('proveniência distingue publicação legada, prova verificada e ausência sem revelar recibo', async () => {
  const published = { ...version, status: 'published', latest: true, published_at: new Date() };
  const approved = { ...version, id: 18 };
  const receipt = { round: 1, approved_revision: 18, published_revision: 19, digest_profile: 'ntc-publication-jsonb-v1', digest, dependencies: { categories: [2], media: [] }, reopened_revision: null };
  const options = { head: [{ ...head, revision: 18, published_revision: 19 }], versions: { 19: [published], 18: [approved] } };
  for (const [receipts, classification] of [[{}, 'indeterminate'], [{ 19: [receipt] }, 'verified']]) {
    const f = fixture({ ...options, receipts });
    assert.deepEqual(await readProvenance(f.client, actor, { id: 12, target: 19 }, f.read), { status: 200, body: { id: 12, publishedRevision: 19, classification } });
  }
  const f = fixture();
  assert.equal((await readProvenance(f.client, actor, { id: 12, target: 19 }, f.read)).status, 404);
});

test('comparação de rascunho recente conserva estrutura e revalida referências', async () => {
  const f = fixture({ versions: { 19: [version] } });
  const result = await readComparison(f.client, head, structure, 19, actor, f.read, f.refs);
  assert.equal(result.status, 200);
  assert.equal(result.body.current.revision, 20);
  assert.equal(result.body.previous.revision, 19);
  assert.equal(result.body.previous.title, 'Anterior');
  assert.equal(result.body.previous.reviewState, 'editing');
  assert.deepEqual(result.body.previous.categories, [2]);
  assert.deepEqual(f.calls.at(-1), { refs: true });
  const denied = fixture({ versions: { 19: [version] }, refs: false });
  assert.equal((await readComparison(denied.client, head, structure, 19, actor, denied.read, denied.refs)).status, 404);
});

test('comparação recusa revisão alheia, rascunho fora da janela e publicação sem prova', async () => {
  for (const options of [{ versions: { 19: [{ ...version, owner_id: 43 }] } }, { history: [history[0]], versions: { 19: [version] } }, { versions: { 19: [{ ...version, status: 'published', published_at: new Date() }] } }]) {
    const f = fixture(options);
    assert.equal((await readComparison(f.client, head, structure, 19, actor, f.read, f.refs)).status, 404);
    assert.equal(f.calls.some(c => c.refs), false);
  }
});
