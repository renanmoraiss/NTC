import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyPublication, recordPublication, recordWithdrawal } from './native-publication-evidence.mts';

const digest = 'a'.repeat(64);
const head = { id: 12, owner_id: 42, revision: 3, review_round: 1, published_revision: 4 };
const content = { owner_id: 42, slug: 'pagina', kind: 'page', title: 'Título', summary: null };
const common = { ...content, cover: null, source_date: null, source_modified: null };
const published = { ...common, id: 4, status: 'published', latest: true, published_at: new Date() };
const approved = { ...common, id: 3, status: 'draft', latest: false, published_at: null };
const structure = { body: [], categories: [2] };
const receipt = { round: 1, approved_revision: 3, published_revision: 4, digest_profile: 'ntc-publication-jsonb-v1', digest, dependencies: { categories: [2], media: [] }, reopened_revision: null };
function fixture(options = {}) {
  const calls = [];
  const value = (key, fallback) => Object.hasOwn(options, key) ? options[key] : fallback;
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows = [];
    if (sql.includes('FROM public._entries_v')) rows = values[1] === 4 ? value('published', [published]) : value('approved', [approved]);
    if (sql.includes('LEFT JOIN ntc_security.publication_withdrawals')) rows = value('receipt', [receipt]);
    if (sql.startsWith('SELECT encode')) rows = value('digest', [{ digest }]);
    return { rows, rowCount: sql.startsWith('INSERT') ? value('inserted', 1) : rows.length };
  } };
  const read = async (c, id, version) => {
    assert.equal(c, client); assert.equal(version, true); calls.push({ read: id });
    if (options.readError) throw new Error(options.readError);
    return value('structure', structure);
  };
  return { calls, client, classify: (h = head) => classifyPublication(client, h, 4, read) };
}

test('publicação ativa confere ambas as versões e o digest jsonb do PostgreSQL', async () => {
  const f = fixture();
  assert.deepEqual(await f.classify(), { classification: 'verified', receipt });
  assert.deepEqual(f.calls.filter(c => c.read).map(c => c.read), [4, 3]);
  const hashes = f.calls.filter(c => c.sql?.startsWith('SELECT encode'));
  assert.equal(hashes.length, 2);
  for (const c of hashes) assert.deepEqual(JSON.parse(c.values[0]), { owner: 42, slug: 'pagina', kind: 'page', title: 'Título', summary: '', ...structure });
  assert.match(hashes[0].sql, /sha256\(convert_to\(\(\$1::jsonb\)::text, 'UTF8'\)\)/);
});

test('ausência de recibo e versões mantém distinção entre indeterminado e não encontrado', async () => {
  for (const [options, classification] of [[{ receipt: [] }, 'indeterminate'], [{ receipt: [], published: [] }, 'not_found'], [{ published: [] }, 'indeterminate'], [{ approved: [] }, 'indeterminate']]) assert.deepEqual(await fixture(options).classify(), { classification });
});

test('retirada exige versão não atual e recibo de reabertura', async () => {
  const h = { ...head, published_revision: null, revision: 5 };
  const options = { published: [{ ...published, latest: false }], receipt: [{ ...receipt, reopened_revision: 5 }] };
  assert.equal((await fixture(options).classify(h)).classification, 'verified');
  assert.equal((await fixture({ ...options, receipt: [receipt] }).classify(h)).classification, 'inconsistent');
});

test('recusa divergências de recibo, proprietário, conteúdo, dependências e digest', async () => {
  for (const options of [{ receipt: [{ ...receipt, published_revision: 5 }] }, { receipt: [{ ...receipt, digest: 'bad' }] }, { receipt: [receipt, receipt] }, { approved: [{ ...approved, owner_id: 43 }] }, { digest: [{ digest: 'b'.repeat(64) }] }, { digest: [] }, { structure: { ...structure, categories: [3] } }, { receipt: [{ ...receipt, dependencies: { categories: [2], media: [{ id: 1, sha256: digest }] } }] }]) assert.deepEqual(await fixture(options).classify(), { classification: 'inconsistent' });
  await assert.rejects(fixture({ published: [{ ...published, id: 5 }] }).classify(), /Evidência editorial/);
});

test('estrutura incompatível classifica inconsistência; falha de infraestrutura propaga', async () => {
  assert.deepEqual(await fixture({ readError: 'Estrutura editorial incompatível.' }).classify(), { classification: 'inconsistent' });
  await assert.rejects(fixture({ readError: 'database offline' }).classify(), /database offline/);
});

test('grava recibo com conteúdo e dependências parametrizados; retirada legada não inventa recibo', async () => {
  const f = fixture();
  await recordPublication(f.client, { id: 7 }, { ...head, ...content }, 4, structure, []);
  assert.deepEqual(f.calls[0].values.slice(0, 5), [12, 1, 3, 4, 7]);
  assert.deepEqual(JSON.parse(f.calls[0].values[6]), receipt.dependencies);
  await recordWithdrawal(f.client, { id: 7 }, head, 5);
  assert.deepEqual(f.calls[1].values, [12, 1, 4, 5, 7]);
  await recordWithdrawal(fixture({ inserted: 0 }).client, { id: 7 }, head, 5);
  await assert.rejects(recordWithdrawal(fixture({ inserted: 2 }).client, { id: 7 }, head, 5), /Recibo de retirada/);
  await assert.rejects(recordPublication(fixture({ inserted: 0 }).client, { id: 7 }, { ...head, ...content }, 4, structure, []), /Recibo de publicação/);
});
