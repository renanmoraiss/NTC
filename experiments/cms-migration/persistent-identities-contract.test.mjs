import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { proposePersistentIdentities } from './persistent-identities.mts';

import { loadContentCollections } from './payload-contract-schema.mjs';

// Use the same candidate content model as the local migration review.
const schema = await loadContentCollections();
const record = (collection, key, data, identityStatus = 'review-required') => ({ collection, key, data, identityStatus, source: key });
const media = (filename, mime = 'image/png') => ({ filename, mime, sha256: 'a'.repeat(64), bytes: 32, rights: 'unverified', integrityPassed: true, cmsCompatible: mime !== 'image/gif' });
const mediaRecord = file => record('media', file.filename, { sourcePath: file.filename, sha256: file.sha256, mime: file.mime, rights: file.rights });
function fixture(records, files = []) {
  const plan = { readyForImport: false, summary: { errors: 0 }, records };
  const candidates = records.map(r => ({ id: r.collection + ':' + r.key, candidateFields: r.identityStatus === 'stable-source' ? { slug: r.key } : {} }));
  const contract = { readyForImport: false, summary: { fieldIssues: 0 }, records: candidates, identityFingerprint: fingerprint(plan), contractFingerprint: fingerprint(candidates) };
  return { plan, contract, audit: { readyForImport: false, integrityPassed: true, files }, schema: schema.map(collection => ({ ...collection, ...(collection.upload ? { upload: { ...collection.upload, mimeTypes: [...collection.upload.mimeTypes] } } : {}) })) };
}
const run = f => proposePersistentIdentities(f.plan, f.contract, f.schema, f.audit);

test('preserva ordem, slugs e fingerprints sem autorizar importação', () => {
  const f = fixture([record('people', 'former/0', { title: 'Álvaro' }), record('equipment', 'software/0', { title: 'CAD 1.0', kind: 'software' }), record('partners', 'partner/0', { title: 'A & B' }), record('projects', 'nodes/0', { title: 'Projeto X' }), record('publications', 'number/2', { title: 'Paper', year: 2020 }), record('entries', 'noticia', {}, 'stable-source')]);
  const before = fingerprint(f.plan);
  const result = run(f);
  assert.deepEqual(result.proposals.map(p => p.proposedSlug), ['alvaro', 'software-cad-1-0', 'parceiro-a-b', 'projeto-projeto-x', 'publicacao-2020-2', 'noticia']);
  assert.equal(result.readyForImport, false);
  assert.equal(result.summary.authorized, 0);
  assert.equal(result.proposalFingerprint, fingerprint(result.proposals));
  assert.equal(fingerprint(f.plan), before);
  assert.deepEqual(run(f), result);
});

test('colisões permanecem conflitos separados por coleção', () => {
  const r = run(fixture([record('people', 'alvaro', {}, 'stable-source'), record('people', 'former/0', { title: 'Álvaro' }), record('partners', 'partner/0', { title: 'Álvaro' })]));
  assert.equal(r.summary.conflicts, 2);
  assert.deepEqual(r.proposals.map(p => p.status), ['conflict-review', 'conflict-review', 'pending-review']);
});

test('mídias de bytes iguais preservam identidade por caminho e bloqueios', () => {
  const files = [media('a.png'), media('b.png'), media('c.gif', 'image/gif')];
  const r = run(fixture(files.map(mediaRecord), files));
  assert.equal(r.summary.mediaFilenameProposals, 2);
  assert.notEqual(r.proposals[0].proposedFilename, r.proposals[1].proposedFilename);
  assert.equal(r.proposals[2].proposedFilename, null);
  assert.ok(r.proposals.every(p => p.rights === 'unverified' && p.blockers.includes('rights-authorization')));
});

test('nega integridade de arquivo não booleana e formato sem extensão conhecida', () => {
  const file = media('a.png');
  const f = fixture([mediaRecord(file)], [file]);
  file.integrityPassed = 'true';
  assert.throws(() => run(f), /Media proposal evidence mismatch/);
  const unknown = media('a.avif', 'image/avif');
  const g = fixture([mediaRecord(unknown)], [unknown]);
  g.schema.find(c => c.slug === 'media').upload.mimeTypes.push('image/avif');
  assert.throws(() => run(g), /Media format contract mismatch/);
});

test('nega evidência alterada, autorização antecipada e mídias não representadas', () => {
  const file = media('a.png');
  const f = fixture([mediaRecord(file)], [file]);
  file.sha256 = 'b'.repeat(64);
  assert.throws(() => run(f), /Media proposal evidence mismatch/);
  const g = fixture([record('people', 'former/0', { title: 'Name' })]);
  g.plan.readyForImport = true;
  assert.throws(() => run(g), /verified review inputs/);
  assert.throws(() => run(fixture([], [media('a.png')])), /Unrepresented audited media/);
});

test('modelo real preserva os dez domínios de conteúdo e os limites de slug', () => {
  assert.deepEqual(schema.map(c => c.slug).sort(), ['categories', 'entries', 'equipment', 'laboratories', 'media', 'partners', 'people', 'projects', 'publications', 'services']);
  const f = fixture([record('services', 'tecnica', {}, 'stable-source'), record('entries', 'api', {}, 'stable-source'), record('people', 'former/0', { title: 'a'.repeat(161) })]);
  assert.deepEqual(run(f).proposals.map(p => p.status), ['pending-review', 'conflict-review', 'conflict-review']);
});

test('modificação da lista MIME de uma fixture não contamina outra revisão', () => {
  const file = media('a.avif', 'image/avif');
  const first = fixture([mediaRecord(file)], [file]);
  first.schema.find(c => c.slug === 'media').upload.mimeTypes.push('image/avif');
  assert.throws(() => run(first), /Media format contract mismatch/);
  const second = fixture([mediaRecord(file)], [file]);
  assert.deepEqual(second.schema.find(c => c.slug === 'media').upload.mimeTypes, ['image/jpeg', 'image/png', 'image/webp']);
  assert.throws(() => run(second), /Media format contract mismatch/);
});
