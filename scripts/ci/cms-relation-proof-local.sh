#!/usr/bin/env bash
# Complementary local synthetic proof. Does not modify the checkout, CI, or existing databases.
set -euo pipefail
umask 077
[[ $# == 0 && $(id -u) != 0 && $(uname -s) == Linux ]]
[[ -z "${CI:-}${GITHUB_ACTIONS:-}${VERCEL:-}${RUNNER_ENVIRONMENT:-}${DOCKER_HOST:-}${DOCKER_CONTEXT:-}" ]]
[[ $(uname -r | tr '[:upper:]' '[:lower:]') == *microsoft* ]]
wslinfo_bin=$(command -v wslinfo || true)
[[ -n "$wslinfo_bin" ]] || wslinfo_bin=/usr/lib/wsl/wslinfo
[[ -x "$wslinfo_bin" && $("$wslinfo_bin" --networking-mode) == nat ]]
export PATH="$HOME/.local/opt/node-v24.23.0-linux-x64/bin:/usr/bin:/bin"
[[ $(node -v) == v24.23.0 && $(npm -v) == 11.21.3 ]]
BASE=205f3cb8d3345f1f6be4b5f46642a38b429ed630
SOURCE="${NTC_RELATION_PROOF_SOURCE:-$HOME/projects/NTC-Website}"
cd "$SOURCE"
[[ $(git branch --show-current) == feat/cms-migration-reconciliation && $(git rev-parse HEAD) == "$BASE" && -z $(git status --porcelain=v1 --untracked-files=all) ]]
[[ $(git hash-object experiments/cms-migration/relation-resolution.mjs) == 077fcfffb6e33914e017271fe05fd7a57a635d1f ]]
[[ $(git hash-object experiments/cms-migration/persisted-projection.mjs) == ee76eabd468da90dc465c5719a18a867a6d9d37a ]]
ROOT="$HOME/ntc-quality-evidence/$BASE"
mkdir -p "$ROOT"
EVIDENCE=$(mktemp -d "$ROOT/real-relation-proof.XXXXXXXX")
WORK=$(mktemp -d "$HOME/projects/ntc-real-relation-proof.XXXXXXXX")
RUN=$(basename "$WORK")
NAME="$RUN"
IMAGE='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
PORT=15434
DB=ntc_cms_relation_poc
container_started=0
volumes_recorded=0
cleanup_ok=0
printf 'commit=%s\nmode=local-synthetic-only\n' "$BASE" > "$EVIDENCE/commit.txt"
echo "Evidencias: $EVIDENCE"
echo "Ambiente descartavel: $WORK"
# Use sudo for Docker only; npm/Node run as the normal user, with no Docker group grant.
docker_cmd() { sudo -- /usr/bin/docker --host unix:///var/run/docker.sock "$@"; }
finish() {
  local code=$?
  trap - EXIT
  set +e
  if ((container_started)); then
    # Remove only the container bearing this run's unique label, and its anonymous volume.
    local label
    label=$(docker_cmd inspect --format '{{index .Config.Labels "ntc.relation-proof"}}' "$NAME" 2>/dev/null)
    if [[ "$label" == "$RUN" ]]; then
      docker_cmd rm -fv "$NAME" >> "$EVIDENCE/cleanup.log" 2>&1 || code=1
    else
      echo 'Container identity not confirmed; cleanup requires manual inspection.' >> "$EVIDENCE/cleanup.log"
      code=1
    fi
  fi
  rm -f -- "$WORK/postgres.env" "$WORK/private-command.log"
  if ((volumes_recorded)); then
    docker_cmd volume ls -q | LC_ALL=C sort > "$EVIDENCE/volumes-after.txt"
    local volume_status=$? containers ports
    if [[ $volume_status == 0 ]] && containers=$(docker_cmd ps -aq) && ports=$(ss -H -ltn "sport = :$PORT") && cmp -s "$EVIDENCE/volumes-before.txt" "$EVIDENCE/volumes-after.txt" && [[ -z "$containers" && -z "$ports" ]]; then
      cleanup_ok=1
      echo 'CLEANUP APROVADO: nenhum container, volume ou porta residual' | tee -a "$EVIDENCE/cleanup.log"
    else
      code=1
      echo 'CLEANUP NAO CONFIRMADO' | tee -a "$EVIDENCE/cleanup.log"
    fi
  fi
  local actual_head actual_status
  if ! actual_head=$(git -C "$SOURCE" rev-parse HEAD) || ! actual_status=$(git -C "$SOURCE" status --porcelain=v1 --untracked-files=all) || [[ "$actual_head" != "$BASE" || -n "$actual_status" ]]; then code=1; fi
  if ((cleanup_ok != 1)); then code=1; fi
  printf 'exit_code=%s\ncleanup_confirmed=%s\n' "$code" "$cleanup_ok" > "$EVIDENCE/exit-code.txt"
  if ! (set -e; cd "$EVIDENCE"; find . -type f ! -name SHA256SUMS -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS; sha256sum -c SHA256SUMS); then
    code=1
    printf 'exit_code=1\ncleanup_confirmed=%s\nmanifest_failed=1\n' "$cleanup_ok" > "$EVIDENCE/exit-code.txt"
  fi
  if ((code == 0 && cleanup_ok == 1)); then
    echo 'PROVA REAL CMS APROVADA; CHECKOUT E BANCOS EXISTENTES PRESERVADOS; NENHUM PUSH'
  else
    [[ $code != 0 ]] || code=1
    echo "INTERROMPIDO: preserve $EVIDENCE e $WORK; nao repetir automaticamente."
  fi
  echo "Evidencias: $EVIDENCE"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Export only committed tracked files, never copy .env or ignored content.
mkdir "$WORK/source" "$WORK/proof" "$WORK/proof/import-migrations"
git archive "$BASE" experiments/cms-migration experiments/cms-content experiments/cms-identity experiments/cms-foundation | tar -x -C "$WORK/source"
P="$WORK/proof"
E="$WORK/source/experiments"
cp "$E/cms-foundation/package.template.json" "$P/package.json"
cp "$E/cms-foundation/"{package-lock.json,tsconfig.json} "$P/"
cp "$E/cms-content/content-model.mjs" "$P/"
cp "$E/cms-identity/"{native-identity-boundary.mjs,native-mfa-boundary.mjs} "$P/"
for file in provenance-proof.mjs institutional-import.mjs payload-contract.mjs identity-plan.mjs import-review.mjs persisted-projection.mjs relation-resolution.mjs; do
  cp "$E/cms-migration/$file" "$P/"
done
# Check every adopted migration artifact against the reviewed SHA-256 values.
python3 - "$E/cms-migration/provenance-migrations" "$P/import-migrations" <<'PY'
import hashlib, json, pathlib, shutil, sys
source, dest = map(pathlib.Path,sys.argv[1:])
expected = {
 '20261213_021805_content_import.json':'ed1018c45d0377538539284dee9528958b39bdc5bd501bdc7e220b6d592a7975',
 '20261213_021805_content_import.ts':'2cb950cc23a3724a797e8dd35976fff8eff1388507ff2a452d573b33bd066aa9',
 '20261213_063506_import_provenance.json':'7e56f9f9a36de1a99f933f3c4c9e406681a5837973e6c86b52f37515fde601cf',
 '20261213_063506_import_provenance.ts':'64b122d9a0f898718884a8de4954ab65c7e6cce16a3f0029d1b34846cb956d66',
 'index.ts':'84a59485dd25d0d20f203088828ac5153e4a92ab11c00be49e73ecc7db5a3bab',
 'provenance-reversibility-proof.sql':'5a7ffd0ea1373118b52b44d980173e2e8b8a5ae25a9d8d0e9c11f3b29e99e2ed',
}
manifest=json.loads((source/'review-manifest.json').read_text())
assert {a['name']:a['formattedSha256'] for a in manifest['artifacts']} == expected
for name,digest in expected.items():
    path=source/name
    assert hashlib.sha256(path.read_bytes()).hexdigest()==digest, name
    if name.endswith(('.ts','.json')): shutil.copyfile(path,dest/name)
print('MIGRATIONS REVISADAS: 6/6 hashes confirmados')
PY
# Adapt only the archived private configuration. Original source and its guards are unchanged.
python3 - "$E/cms-migration/import-provenance-proof.config.mjs" "$P/payload.config.mjs" <<'PY'
import pathlib,sys
src,dst=map(pathlib.Path,sys.argv[1:]); s=src.read_text()
assert s.count("url.port !== '5432'")==1
assert s.count('ntc_cms_provenance_poc')==3
assert s.count('ntc-cms-provenance-disposable-v1')==1
s=s.replace('ntc_cms_provenance_poc','ntc_cms_relation_poc').replace('ntc-cms-provenance-disposable-v1','ntc-cms-relation-disposable-v1').replace('NTC_CMS_PROVENANCE_POC','NTC_CMS_RELATION_PROOF').replace('NTC_CMS_PROVENANCE_DATABASE_URL','NTC_CMS_RELATION_DATABASE_URL').replace("url.port !== '5432'", "url.port !== '15434' ||\n  !/^[a-f0-9]{64}$/.test(url.password)")
s=s.replace('  env.CI ||','  env.NTC_CMS_PROVENANCE_POC ||\n  env.NTC_CMS_PROVENANCE_DATABASE_URL ||\n  env.RUNNER_ENVIRONMENT ||\n  env.CI ||',1)
dst.write_text(s)
PY
cat > "$P/synthetic-relation-integration.mjs" <<'NTC_RUNNER_EOF'
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import sharp from 'sharp';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { createContentCollections } from './content-model.mjs';
import { fingerprint } from './payload-contract.mjs';
import { compileInstitutionalBatch } from './institutional-import.mjs';
import { projectPersistedDocument } from './persisted-projection.mjs';
import { relationOperationFingerprint, resolveInstitutionalRelations } from './relation-resolution.mjs';
import { provenanceCollection } from './provenance-proof.mjs';

// Fixed synthetic fixtures only. No caller-supplied records, institutional data or public API.
assert.equal(process.argv.length, 2);
const schema = createContentCollections();
const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#336699' } }).png().toBuffer();
const digest = createHash('sha256').update(bytes).digest('hex');
const filename = 'synthetic-relation-proof.png';
const mediaKey = 'synthetic/relation-proof.png';
const cat = 'categories:relation-proof-a';
const cat2 = 'categories:relation-proof-b';
const media = 'media:' + mediaKey;
const entry = 'entries:relation-proof-entry';
const service = 'services:relation-proof-service';
const lab = 'laboratories:relation-proof-lab';
const person = 'people:relation-proof-person';
const partner = 'partners:relation-proof-partner';
const rel = (field, id) => ({ field, collection: id.slice(0, id.indexOf(':')), key: id.slice(id.indexOf(':') + 1) });
const image = { blockType: 'image', alt: 'Synthetic image', caption: 'Synthetic caption' };
const body = (blocks) => ({ issues: [], candidates: blocks.map((fields, index) => ({ index, source: `synthetic/blocks/${index}`, fields, relations: fields.blockType === 'image' ? [rel('media', media)] : [] })) });
const record = (id, fields, relations = [], blocks = null) => ({
  id, source: 'synthetic/' + id, candidateFields: fields, relations, body: blocks,
  pending: ['owner'], blockers: ['not-authorized-for-write'], fieldIssues: [],
});
const r = (id, fields = {}, relations = [], blocks = null) => record(id, {slug: id.split(':')[1], title: 'Synthetic ' + id.split(':')[1], ...fields}, relations, blocks);
const records = [
  r(cat), r(cat2),
  record(media, { title: 'Synthetic image', alt: 'Synthetic image', sourcePath: mediaKey, sourceDigest: digest, rights: 'unverified' }),
  r(entry, {kind: 'post', summary: 'Synthetic summary', sourceDate: '2020-01-01'}, [rel('categories', cat2), rel('categories', cat), rel('cover', media)], body([
    {blockType: 'paragraph', runs: [{text: 'Synthetic paragraph', format: 'strong', href: '/quem-somos/'}]},
    {blockType: 'heading', text: 'Synthetic heading', level: 'h2'},
    {blockType: 'list', style: 'ordered', items: [{runs: [{text: 'Synthetic item', format: 'plain'}]}]},
    image,
  ])),
  r(service, {description: 'Synthetic service'}, [rel('page', entry)], body([image])),
  r(lab, {code: 'SYN', description: 'Synthetic laboratory'}, [rel('services', service), rel('photos', media)]),
  r('equipment:relation-proof-equipment', {kind: 'equipment', year: 2020, brand: 'Synthetic brand'}, [rel('laboratory', lab), rel('photo', media)]),
  r(person, {membership: 'unverified', biography: 'Synthetic biography'}, [rel('portrait', media)]),
  r(partner, {description: 'Synthetic partner'}, [rel('logo', media)]),
  r('publications:relation-proof-publication', {year: 2020, citation: 'Synthetic reference'}, [rel('people', person)]),
  r('projects:relation-proof-project', {description: 'Synthetic project'}, [rel('people', person), rel('partners', partner), rel('laboratories', lab)]),
];
const contract = { readyForImport: false, summary: { fieldIssues: 0, blocked: records.length }, schemaFingerprint: fingerprint('synthetic-schema-v1'), identityFingerprint: fingerprint('synthetic-identities-v1'), contractFingerprint: fingerprint(records), records, unresolved: [], deferred: [], globalBlockers: ['synthetic-only', 'mandatory-ci-pending'] };
const proposals = records.map((item) => ({ id: item.id, source: item.source, sourceFingerprint: fingerprint(item.source), candidateFingerprint: fingerprint(item), status: 'pending-review', ...(item.id === media ? { kind: 'media', proposedFilename: filename, byteDigest: digest, bytes: bytes.length, mime: 'image/png' } : { kind: 'existing-source-slug', proposedSlug: item.candidateFields.slug }) }));
const identities = { readyForImport: false, summary: { authorized: 0 }, contractFingerprint: contract.contractFingerprint, identityFingerprint: contract.identityFingerprint, proposals, proposalFingerprint: fingerprint(proposals) };
const batch = compileInstitutionalBatch(contract, identities, schema);
assert.equal(batch.summary.records, 11);
assert.equal(batch.summary.blocked, 11);
assert.equal(batch.summary.authorized, 0);
assert.equal(new Set(batch.operations.map((x) => x.collection)).size, 10);
const byKey = new Map(batch.operations.map((x) => [x.id, x]));
const opts = { depth: 0, overrideAccess: true, draft: true };
const payload = await getPayload({ config });
let stage = 'empty database';
const find = async (collection, field, value, req) => {
  const result = await payload.find({ collection, depth: 0, overrideAccess: true, limit: 2, ...(collection === provenanceCollection || collection === 'users' ? {} : { draft: true }), ...(field ? { where: { [field]: { equals: value } } } : {}), ...(req ? { req } : {}) });
  assert.equal(result.docs.length, result.totalDocs, 'Ambiguous or incomplete lookup');
  return result.docs;
};
const count = async (collection, versions = false) => (await (versions ? payload.findVersions({ collection, limit: 1, overrideAccess: true }) : payload.find({ collection, limit: 1, depth: 0, overrideAccess: true, ...(['users', provenanceCollection].includes(collection) ? {} : {draft: true}) }))).totalDocs;
const counts = async () => {
  const result = [];
  for (const {slug} of schema) result.push(await count(slug), await count(slug, true));
  result.push(await count(provenanceCollection));
  return result;
};
const getId = (map, key) => {
  const id = map.get(key)?.id;
  assert.ok(Number.isSafeInteger(id) && id > 0, 'Missing synthetic physical ID');
  return id;
};
// Independent construction from fixture values and confirmed physical IDs, not persisted document fields.
function expectedFields(fields, input) {
  return Object.fromEntries(fields.map((field) => {
    const value = input[field.name];
    if (field.type === 'blocks') return [field.name, (value ?? []).map((block) => ({ blockType: block.blockType, blockName: null, ...expectedFields(field.blocks.find((x) => x.slug === block.blockType).fields, block) }))];
    if (field.type === 'array') return [field.name, (value ?? []).map((row) => expectedFields(field.fields, row))];
    if (field.hasMany) return [field.name, value ?? []];
    return [field.name, value ?? null];
  }));
}
function inputFor(operation, owner, map) {
  const data = { ...structuredClone(operation.fields), owner };
  for (const binding of operation.bindings) {
    const ids = binding.targets.map((key) => getId(map, key));
    data[binding.field] = binding.many ? ids : ids[0];
  }
  if (operation.body !== null) data.body = operation.body.map((block) => ({ ...structuredClone(block.fields), ...(block.mediaTarget ? { media: getId(map, block.mediaTarget) } : {}) }));
  return data;
}
function projectionFor(operation, doc, data) {
  const definition = schema.find((x) => x.slug === operation.collection);
  const expected = expectedFields(definition.fields, data);
  const projected = projectPersistedDocument(operation.collection, doc, schema);
  assert.equal(projected.status, 'draft');
  assert.equal(projected.lookupValue, operation.lookup.value);
  if (operation.collection === 'media') {
    // Framework-generated URL/focal metadata: admit only explicit fixture alternatives.
    // The choice is then pinned in the provenance fingerprint for all subsequent reads.
    const p = projected.projectedData;
    assert.ok([null, '/api/media/file/' + filename].includes(p.url), 'Unexpected synthetic media URL');
    assert.equal(p.thumbnailURL, null);
    assert.ok((p.focalX === null && p.focalY === null) || (p.focalX === 50 && p.focalY === 50), 'Unexpected synthetic focal metadata');
    Object.assign(expected, { filename, mimeType: 'image/png', filesize: bytes.length, width: 3, height: 2, focalX: p.focalX, focalY: p.focalY, url: p.url, thumbnailURL: null });
  }
  assert.deepEqual(projected.projectedData, expected, 'Persisted semantic projection differs from fixture');
  return expected;
}
async function seed(owner, inject = false) {
  const tx = await payload.db.beginTransaction();
  assert.ok(tx != null, 'Transaction required');
  const req = { transactionID: tx };
  const map = new Map();
  try {
    for (const operation of batch.operations) {
      stage = 'seed ' + operation.collection;
      const data = inputFor(operation, owner, map);
      const created = await payload.create({ collection: operation.collection, ...opts, req, data: { ...data, _status: 'draft' }, ...(operation.collection === 'media' ? {file: { data: Buffer.from(bytes), name: filename, mimetype: 'image/png', size: bytes.length }} : {}) });
      const docs = await find(operation.collection, operation.lookup.field, operation.lookup.value, req);
      assert.equal(docs.length, 1);
      assert.equal(docs[0].id, created.id);
      const expectedData = projectionFor(operation, docs[0], data);
      const row = await payload.create({ collection: provenanceCollection, depth: 0, overrideAccess: true, req, data: { logicalKey: operation.id, physicalKey: `${operation.collection}:${created.id}`, contentCollection: operation.collection, documentId: created.id, operationFingerprint: relationOperationFingerprint(batch, operation), dataFingerprint: fingerprint(expectedData) } });
      assert.ok(Number.isSafeInteger(row.id) && row.id > 0);
      map.set(operation.id, {id: created.id, rowId: row.id, expectedData});
    }
    if (inject) throw new Error('Injected synthetic rollback');
  } catch (error) {
    await payload.db.rollbackTransaction(tx);
    throw error;
  }
  stage = 'commit synthetic fixture';
  // No automatic retry or rollback claim after uncertain commit.
  await payload.db.commitTransaction(tx);
  return map;
}
async function inspect(map, { edited = false } = {}) {
  const tx = await payload.db.beginTransaction();
  assert.ok(tx != null, 'Transaction required');
  const req = { transactionID: tx };
  try {
    const observed = new Map();
    for (const operation of batch.operations) {
      stage = 'read ' + operation.collection;
      const expected = map.get(operation.id);
      const documents = await find(operation.collection, operation.lookup.field, operation.lookup.value, req);
      const forwardRows = await find(provenanceCollection, 'logicalKey', operation.id, req);
      const reverseRows = await find(provenanceCollection, 'physicalKey', `${operation.collection}:${expected.id}`, req);
      assert.equal(documents.length, 1);
      assert.equal(documents[0].id, expected.id);
      assert.equal(forwardRows.length, 1);
      assert.equal(reverseRows.length, 1);
      assert.equal(forwardRows[0].id, expected.rowId);
      assert.deepEqual(forwardRows[0], reverseRows[0]);
      if (!edited || operation.id !== cat) {
        assert.deepEqual(projectPersistedDocument(operation.collection, documents[0], schema).projectedData, expected.expectedData);
        assert.equal(forwardRows[0].dataFingerprint, fingerprint(expected.expectedData));
        assert.equal(forwardRows[0].operationFingerprint, relationOperationFingerprint(batch, operation));
      }
      observed.set(operation.id, { logicalKey: operation.id, documents, forwardRows, reverseRows, expectedData: expected.expectedData });
    }
    for (const operation of batch.operations) {
      stage = 'resolve ' + operation.collection;
      const evidence = operation.dependencies.map((key) => observed.get(key));
      const resolve = (items) => resolveInstitutionalRelations(contract, identities, schema, operation.id, items);
      if (edited && operation.dependencies.includes(cat)) {
        assert.throws(() => resolve(evidence), /Invalid relation resolution evidence/);
        continue;
      }
      const result = resolve(evidence);
      assert.equal(result.readyForImport, false);
      assert.equal(result.authorized, 0);
      assert.equal(result.state, 'relations-resolved-for-review');
      assert.deepEqual(result.bindings, operation.bindings.map((binding) => ({ field: binding.field, many: binding.many, targets: binding.targets.map((logicalKey) => ({logicalKey, documentId: getId(map, logicalKey)})) })));
      assert.deepEqual(result.nestedMedia, (operation.body ?? []).filter((block) => block.mediaTarget).map((block) => ({ index: block.index, logicalKey: block.mediaTarget, documentId: getId(map, block.mediaTarget) })));
      if (evidence.length) {
        const missing = resolve(evidence.slice(1));
        assert.equal(missing.state, 'blocked-missing-evidence');
        assert.deepEqual(missing.bindings, []);
        assert.deepEqual(missing.nestedMedia, []);
      }
    }
  } finally {
    // Read-only review: close the snapshot without any writes.
    await payload.db.rollbackTransaction(tx);
  }
}
try {
  assert.equal(await count('users'), 0, 'Fresh database required');
  assert.ok((await counts()).every((n) => n === 0), 'Fresh content and versions required');
  const owner = await payload.create({ collection: 'users', data: { email: 'relation-proof@example.invalid', password: randomBytes(32).toString('hex'), role: 'author', status: 'active' }, overrideAccess: true, disableVerificationEmail: true });
  assert.ok(Number.isSafeInteger(owner.id) && owner.id > 0);
  await assert.rejects(seed(owner.id, true), /Injected synthetic rollback/);
  assert.ok((await counts()).every((n) => n === 0), 'Rollback must remove all synthetic content, versions and provenance');
  console.log('ROLLBACK INTEGRAL: 11 fixtures, 10 collections, zero residual content, versions or provenance');
  const map = await seed(owner.id);
  const first = await counts();
  for (const [i, definition] of schema.entries()) {
    const expected = definition.slug === 'categories' ? 2 : 1;
    assert.equal(first[2 * i], expected);
    assert.ok(first[2 * i + 1] >= expected);
  }
  assert.equal(first.at(-1), 11);
  await inspect(map);
  await inspect(map);
  assert.deepEqual(await counts(), first, 'Read-only review must not write documents or versions');
  console.log(`PROJECAO REAL: 10/10 colecoes, 11 documentos, 11 proveniencias`);
  console.log(`RELACOES REAIS: ${batch.summary.topLevelRelations} de topo, ${batch.summary.nestedMediaRelations} internas, ordem e identidade verificadas`);
  stage = 'synthetic editorial conflict';
  await payload.update({collection: 'categories', id: getId(map, cat), ...opts, data: {title: 'Synthetic editorial divergence'}});
  const editedCounts = await counts();
  await inspect(map, {edited: true});
  assert.deepEqual(await counts(), editedCounts);
  const [changed] = await find('categories', 'slug', 'relation-proof-a');
  assert.equal(changed.title, 'Synthetic editorial divergence');
  console.log('CONFLITO EDITORIAL REAL RECUSADO; SEM SOBRESCRITA');
  console.log('PROVA REAL DE PROJECAO E RELACOES APROVADA; AUTORIZACOES INSTITUCIONAIS=0');
} catch (error) {
  // Never log actual row content, credentials or SQL. Fixture fields are synthetic.
  console.error('FAIL_STAGE=' + stage + '; ERROR=' + (error?.name ?? 'Error') + '; CODE=' + (typeof error?.code === 'string' ? error.code : 'none'));
  // Assertion and internal projection diagnostics are safe only for this synthetic experiment.
  if (error?.name === 'AssertionError') console.error(String(error.message).slice(0, 2000));
  else if (['Invalid persisted content projection', 'Invalid relation resolution evidence'].includes(error?.message)) console.error(error.message);
  process.exitCode = 1;
} finally {
  await payload.destroy();
}
NTC_RUNNER_EOF
node --check "$P/payload.config.mjs"
node --check "$P/synthetic-relation-integration.mjs"
cp "$P/synthetic-relation-integration.mjs" "$P/payload.config.mjs" "$EVIDENCE/"
(cd "$P"; sha256sum *.mjs package.json package-lock.json import-migrations/*) > "$EVIDENCE/proof-inputs.sha256"
# Install strictly before provisioning any container. No existing project .env is loaded.
cd "$P"
clean_node() { /usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 "$@"; }
clean_node npm ci --engine-strict --strict-peer-deps --strict-allow-scripts --workspaces=false 2>&1 | tee "$EVIDENCE/npm-ci.log"
clean_node npm install-scripts ls 2>&1 | tee "$EVIDENCE/install-scripts.log"
clean_node npm audit --audit-level=info 2>&1 | tee "$EVIDENCE/audit.log"
# No Docker operation uses the host PostgreSQL port or an existing container.
sudo -v
containers=$(docker_cmd ps -aq)
ports=$(ss -H -ltn "sport = :$PORT")
[[ -z "$containers" && -z "$ports" ]]
docker_cmd image inspect "$IMAGE" >/dev/null
docker_cmd volume ls -q | LC_ALL=C sort > "$EVIDENCE/volumes-before.txt"
volumes_recorded=1
ADMIN=$(openssl rand -hex 32)
OWNER=$(openssl rand -hex 32)
printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_INITDB_ARGS=--auth-host=scram-sha-256\n' "$ADMIN" > "$WORK/postgres.env"
# Set before docker run so that a partially created container can still be detected by name.
container_started=1
docker_cmd run --detach --pull=never --name "$NAME" --label "ntc.relation-proof=$RUN" --publish "127.0.0.1:$PORT:5432" --env-file "$WORK/postgres.env" "$IMAGE" > "$EVIDENCE/container-id.txt"
rm -f "$WORK/postgres.env"
[[ $(docker_cmd port "$NAME" 5432/tcp) == "127.0.0.1:$PORT" ]]
ready=0
for i in $(seq 1 60); do
  if docker_cmd exec "$NAME" pg_isready -h 127.0.0.1 -p 5432 -U postgres -d postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[[ $ready == 1 ]]
# Provision only inside this unique container, with a new non-privileged owner.
# The password is transmitted by stdin, never a Git file or terminal history.
if ! docker_cmd exec -i "$NAME" psql -X -w -q -v ON_ERROR_STOP=1 -U postgres -d postgres > "$WORK/private-command.log" 2>&1 <<SQL
CREATE ROLE $DB LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$OWNER';
CREATE DATABASE $DB OWNER $DB;
REVOKE ALL ON DATABASE $DB FROM PUBLIC;
COMMENT ON DATABASE $DB IS 'ntc-cms-relation-disposable-v1';
SQL
then echo 'Provisionamento descartavel falhou; diagnostico privado nao publicado.'; exit 1; fi
rm -f "$WORK/private-command.log"
# Confirm the expected database is pristine before invoking the reviewed migrations.
docker_cmd exec "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -U postgres -d "$DB" -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'" | tee "$EVIDENCE/initial-tables.txt"
grep -Fxq 0 "$EVIDENCE/initial-tables.txt"
URL="postgresql://$DB:$OWNER@127.0.0.1:$PORT/$DB"
# Only these variables reach Payload; do not echo credentials or arbitrary error logs.
run_payload() {
  local log=$1; shift
  local rc=0
  /usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 NODE_ENV=development NTC_CMS_RELATION_PROOF=1 NTC_CMS_RELATION_DATABASE_URL="$URL" PAYLOAD_CONFIG_PATH="$P/payload.config.mjs" "$@" > "$WORK/private-command.log" 2>&1 || rc=$?
  NTC_REDACT_ADMIN="$ADMIN" NTC_REDACT_OWNER="$OWNER" python3 - "$WORK/private-command.log" "$log" <<'PY'
import os,sys,pathlib
source,destination=map(pathlib.Path,sys.argv[1:]); data=source.read_text(errors='replace')
for key in ('NTC_REDACT_ADMIN','NTC_REDACT_OWNER'):
    data=data.replace(os.environ[key],'[REDACTED]')
destination.write_text(data)
PY
  rm -f "$WORK/private-command.log"
  cat "$log"
  return "$rc"
}
run_payload "$EVIDENCE/migrate.log" npm exec --offline -- payload migrate
run_payload "$EVIDENCE/migrate-status.log" npm exec --offline -- payload migrate:status
# Independently verify both migration records and the two required unique provenance indexes.
docker_cmd exec "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -U postgres -d "$DB" -c "SELECT name FROM payload_migrations ORDER BY name" | tee "$EVIDENCE/migration-names.txt"
grep -Fxq 20261213_021805_content_import "$EVIDENCE/migration-names.txt"
grep -Fxq 20261213_063506_import_provenance "$EVIDENCE/migration-names.txt"
docker_cmd exec "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -U postgres -d "$DB" -c "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='import_provenance' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND (indexdef LIKE '%(logical_key)%' OR indexdef LIKE '%(physical_key)%')" | tee "$EVIDENCE/provenance-unique-indexes.txt"
grep -Fxq 2 "$EVIDENCE/provenance-unique-indexes.txt"
run_payload "$EVIDENCE/real-relation-proof.log" node synthetic-relation-integration.mjs
grep -Fxq 'PROVA REAL DE PROJECAO E RELACOES APROVADA; AUTORIZACOES INSTITUCIONAIS=0' "$EVIDENCE/real-relation-proof.log"
unset ADMIN OWNER URL
