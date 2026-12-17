import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { proposePersistentIdentities } from './persistent-identities.mts';
import { loadContentCollections } from './payload-contract-schema.mjs';

const schema = await loadContentCollections();
const record = (collection, key, data, identityStatus = 'review-required') => ({
  collection,
  key,
  data,
  identityStatus,
  source: key,
});
const media = (key, mime = 'image/png') => ({
  filename: key,
  sha256: 'a'.repeat(64),
  mime,
  bytes: 32,
  integrityPassed: true,
  cmsCompatible: mime !== 'image/gif',
  rights: 'unverified',
});
const mediaRecord = (file) =>
  record('media', file.filename, {
    sourcePath: file.filename,
    sha256: file.sha256,
    mime: file.mime,
    rights: 'unverified',
  });
function review(records, files = []) {
  const plan = { readyForImport: false, summary: { errors: 0 }, records };
  const candidateRecords = records.map((item) => ({
    id: item.collection + ':' + item.key,
    candidateFields: item.identityStatus === 'stable-source' ? { slug: item.key } : {},
  }));
  const contract = {
    readyForImport: false,
    summary: { fieldIssues: 0 },
    identityFingerprint: fingerprint(plan),
    contractFingerprint: fingerprint(candidateRecords),
    records: candidateRecords,
  };
  return { plan, contract, audit: { readyForImport: false, integrityPassed: true, files } };
}
const run = (input) => proposePersistentIdentities(input.plan, input.contract, schema, input.audit);

test('propõe slugs sem modificar identidade, ordem ou autorização', () => {
  const input = review([
    record('people', 'formerTeam/0', { title: 'Álvaro da Silva' }),
    record('equipment', 'software/0', { title: 'CAD 1.0', kind: 'software' }),
    record('partners', 'partnerRecords/0', { title: 'A & B' }),
    record('publications', 'number/2', { title: 'Paper', year: 2020 }),
    record('projects', 'nodes/0', { title: 'Projeto X' }),
    record('entries', 'noticia', { title: 'Title' }, 'stable-source'),
  ]);
  const before = JSON.stringify(input);
  const result = run(input);
  assert.deepEqual(
    result.proposals.map((item) => item.proposedSlug),
    [
      'alvaro-da-silva',
      'software-cad-1-0',
      'parceiro-a-b',
      'publicacao-2020-2',
      'projeto-projeto-x',
      'noticia',
    ],
  );
  assert.equal(result.summary.newSlugProposals, 5);
  assert.equal(result.summary.conflicts, 0);
  assert.equal(result.summary.authorized, 0);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(run(input), result);
});

test('colisões de nomes não fundem registros e não alteram slugs existentes', () => {
  const result = run(
    review([
      record('people', 'alvaro', { title: 'Álvaro' }, 'stable-source'),
      record('people', 'formerTeam/0', { title: 'Alvaro' }),
      record('partners', 'partnerRecords/0', { title: 'Alvaro' }),
    ]),
  );
  assert.equal(result.summary.conflicts, 2);
  assert.equal(result.proposals[0].proposedSlug, 'alvaro');
  assert.equal(result.proposals[1].status, 'conflict-review');
  assert.equal(result.proposals[2].status, 'pending-review');
});

test('slug editorial reservado e nome sem representação são conflitos', () => {
  const result = run(
    review([
      record('entries', 'admin', { title: 'Admin' }, 'stable-source'),
      record('people', 'formerTeam/0', { title: '???' }),
    ]),
  );
  assert.equal(result.summary.conflicts, 2);
});

test('bytes iguais em caminhos diferentes não fundem mídias', () => {
  const a = media('web/public/images/a.png');
  const b = media('web/public/images/b.png');
  const c = media('web/public/images/c.gif', 'image/gif');
  const result = run(review([a, b, c].map(mediaRecord), [a, b, c]));
  assert.equal(result.summary.mediaIdentities, 3);
  assert.equal(result.summary.mediaFilenameProposals, 2);
  assert.equal(result.summary.incompatibleMedia, 1);
  assert.notEqual(result.proposals[0].proposedFilename, result.proposals[1].proposedFilename);
  assert.equal(result.proposals[2].proposedFilename, null);
  assert.ok(result.proposals.every((item) => item.rights === 'unverified'));
});

test('alteração de bytes, contrato ou autorização é recusada', () => {
  const a = media('web/public/images/a.png');
  const input = review([mediaRecord(a)], [a]);
  input.audit.files[0].sha256 = 'b'.repeat(64);
  assert.throws(() => run(input), /Media proposal evidence mismatch/);
  const second = review([record('people', 'formerTeam/0', { title: 'Name' })]);
  second.contract.records[0].candidateFields.slug = 'injected';
  assert.throws(() => run(second), /verified review inputs/);
  second.plan.readyForImport = true;
  assert.throws(() => run(second), /verified review inputs/);
});
