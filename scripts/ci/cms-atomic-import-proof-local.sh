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
BASE=a068d1a4ad6a3c8179192391e689ceea25d689bf
SOURCE="${NTC_ATOMIC_PROOF_SOURCE:-$HOME/projects/NTC-Website}"
cd "$SOURCE"
[[ $(git branch --show-current) == feat/cms-migration-reconciliation && $(git rev-parse HEAD) == "$BASE" && -z $(git status --porcelain=v1 --untracked-files=all) ]]
[[ $(git hash-object experiments/cms-migration/relation-resolution.mjs) == 077fcfffb6e33914e017271fe05fd7a57a635d1f ]]
[[ $(git hash-object experiments/cms-migration/persisted-projection.mjs) == ee76eabd468da90dc465c5719a18a867a6d9d37a ]]
ROOT="$HOME/ntc-quality-evidence/$BASE"
mkdir -p "$ROOT"
EVIDENCE=$(mktemp -d "$ROOT/atomic-import-proof.XXXXXXXX")
WORK=$(mktemp -d "$HOME/projects/ntc-atomic-import-proof.XXXXXXXX")
RUN=$(basename "$WORK")
NAME="$RUN"
IMAGE='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
PORT=15435
DB=ntc_cms_atomic_poc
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
    label=$(docker_cmd inspect --format '{{index .Config.Labels "ntc.atomic-proof"}}' "$NAME" 2>/dev/null)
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
    echo 'PROVA ATOMICA SINTETICA APROVADA; AUTORIZACOES INSTITUCIONAIS=0; NENHUM PUSH'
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
# Reuse the previous isolated installation, without modifying its files.
PREVIOUS="$HOME/ntc-quality-evidence/205f3cb8d3345f1f6be4b5f46642a38b429ed630/real-relation-proof.6kD2SSSx"
OLD_PROOF="$HOME/projects/ntc-real-relation-proof.AwAxvHAq/proof"
CONSUMPTION="$HOME/ntc-quality-evidence/$BASE/review-consumption-real.0xiyFoKY"
(
  cd "$PREVIOUS"
  sha256sum -c SHA256SUMS
  grep -Fx 'exit_code=0' exit-code.txt
  grep -Fx 'cleanup_confirmed=1' exit-code.txt
  cd "$CONSUMPTION"
  sha256sum -c SHA256SUMS
  grep -Fx 'exit_code=0' exit-code.txt
  grep -Fx 'cleanup_confirmed=1' exit-code.txt
  grep -Fx "commit=$BASE" commit.txt
) | tee "$EVIDENCE/prior-evidence.log"
sha256sum -c "$CONSUMPTION/inputs.sha256" | tee "$EVIDENCE/prior-consumption-inputs.log"
[[ -d "$OLD_PROOF/node_modules" && ! -L "$OLD_PROOF/node_modules" ]]
(cd "$OLD_PROOF"; sha256sum -c "$PREVIOUS/proof-inputs.sha256") | tee "$EVIDENCE/prior-payload-inputs.log"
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
s=s.replace('ntc_cms_provenance_poc','ntc_cms_atomic_poc').replace('ntc-cms-provenance-disposable-v1','ntc-cms-atomic-disposable-v1').replace('NTC_CMS_PROVENANCE_POC','NTC_CMS_ATOMIC_PROOF').replace('NTC_CMS_PROVENANCE_DATABASE_URL','NTC_CMS_ATOMIC_DATABASE_URL').replace("url.port !== '5432'", "url.port !== '15435' ||\n  !/^[a-f0-9]{64}$/.test(url.password)")
s=s.replace('  env.CI ||','  env.NTC_CMS_PROVENANCE_POC ||\n  env.NTC_CMS_PROVENANCE_DATABASE_URL ||\n  env.RUNNER_ENVIRONMENT ||\n  env.CI ||',1)
assert s.count("isolationLevel: 'serializable'")==1
assert s.count("nspname NOT IN ('public', 'information_schema')")==1
s=s.replace("isolationLevel: 'serializable'", "isolationLevel: 'read committed'")
s=s.replace("nspname NOT IN ('public', 'information_schema')", "nspname NOT IN ('public', 'information_schema', 'ntc_review')")
dst.write_text(s)
PY
# Reuse only dependencies of the verified historical lockfile. The installed tree is trusted local input, not re-audited here.
cmp "$P/package-lock.json" "$OLD_PROOF/package-lock.json"
cmp "$P/package.json" "$OLD_PROOF/package.json"
python3 - "$OLD_PROOF/node_modules" <<'PY'
from pathlib import Path
import os,sys
root=Path(sys.argv[1]).resolve(strict=True)
for directory, dirs, files in os.walk(root,followlinks=False):
    for name in dirs+files:
        p=Path(directory)/name
        if p.is_symlink():
            assert p.resolve(strict=True).is_relative_to(root), 'External dependency symlink'
PY
cp -a "$OLD_PROOF/node_modules" "$P/node_modules"
# Generate the exact prior synthetic candidate with the actual compiler.
python3 - "$E/cms-migration" "$P" <<'PY'
import pathlib,sys
source,dest=map(pathlib.Path,sys.argv[1:])
s=(source/'review-decision-ledger-fixture.mjs').read_text()
old='console.log(JSON.stringify({ proposer, approve, reject, self }));'
assert s.count(old)==1
s="import { relationOperationFingerprint } from './relation-resolution.mjs';\n"+s.replace(old,"assert.equal(batch.operations.length, 1);\nconsole.log(JSON.stringify({ proposer, approve, reject, self, operation: batch.operations[0], operationFingerprint: relationOperationFingerprint(batch, batch.operations[0]), dataFingerprint: fingerprint({ ...batch.operations[0].fields, owner: 1 }) }));")
(source/'atomic-fixture.mjs').write_text(s)
s=(source/'review-consumption-proof.sql').read_text()
for old,new in [("current_database() NOT IN ('ntc_review_consume_poc', 'ntc_review_reject_poc')","current_database() <> 'ntc_cms_atomic_poc'"),("r.rolname = 'ntc_review_owner'","r.rolname = 'ntc_cms_atomic_poc'"),("NOT r.rolcanlogin AND NOT r.rolsuper","r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication AND NOT r.rolbypassrls"),("ntc-review-consumption-disposable-v1","ntc-cms-atomic-disposable-v1")]:
    assert s.count(old)==1, old
    s=s.replace(old,new)
(dest/'review-consumption-isolated.sql').write_text(s)
PY
/usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 node "$E/cms-migration/atomic-fixture.mjs" > "$P/fixture.json"
python3 - "$P" <<'PY'
import json,pathlib,re,sys
p=pathlib.Path(sys.argv[1]); f=json.loads((p/'fixture.json').read_text()); a=f['approve']; o=f['operation']; proposer=f['proposer']; reviewer=a['reviewer']['accountId']; executor='00000000-0000-4000-8000-000000000014'; rs='00000000-0000-4000-8000-000000000013'; es='00000000-0000-4000-8000-000000000015'
assert len({proposer,reviewer,executor,rs,es})==5
assert o['id']=='categories:ledger-proof' and o['collection']=='categories' and o['fields']=={'slug':'ledger-proof','title':'Synthetic category'} and not o['dependencies']
assert a['selected'][0]['id']==o['id'] and a['selected'][0]['candidateFingerprint']==o['candidateFingerprint'] and len(a['selected'])==1
assert a['authorized']==0 and a['readyForImport'] is False and a['decision']=='approve'
for h in [a['batchFingerprint'],a['decisionFingerprint'],f['operationFingerprint'],f['dataFingerprint']]: assert re.fullmatch(r'[a-f0-9]{64}',h)
def q(s): return "'"+s.replace("'","''")+"'"
batch=q(a['batchFingerprint']); decision=q(a['decisionFingerprint']); op=q(f['operationFingerprint']); data=q(f['dataFingerprint']); executor_s=q(es)
seed=f'''BEGIN;
SET LOCAL ROLE ntc_review_owner;
INSERT INTO ntc_review.submissions VALUES ({batch},{q(proposer)});
INSERT INTO ntc_review.proof_accounts VALUES
 ({q(proposer)},'author','active',1),({q(reviewer)},'editor','active',1),({q(executor)},'administrator','active',1);
INSERT INTO ntc_review.proof_sessions VALUES
 ({q(rs)},{q(reviewer)},1,'mfa',NULL,clock_timestamp()+interval '20 minutes',clock_timestamp()+interval '20 minutes'),
 ({executor_s},{q(executor)},1,'mfa',NULL,clock_timestamp()+interval '20 minutes',clock_timestamp()+interval '20 minutes');
SELECT ntc_review.record_candidate({q(json.dumps(a,ensure_ascii=True,separators=(',',':')))}::jsonb);
INSERT INTO ntc_review.proof_review_sessions VALUES ({decision},{q(rs)});
REVOKE EXECUTE ON FUNCTION ntc_review.consume_synthetic_review(text,text,uuid) FROM ntc_review_executor;
GRANT USAGE ON SCHEMA ntc_review TO ntc_cms_atomic_poc;
GRANT SELECT ON ntc_review.proof_receipts TO ntc_cms_atomic_poc;
CREATE FUNCTION ntc_review.atomic_synthetic_provenance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
BEGIN
  IF (NEW.logical_key='categories:ledger-proof' AND NEW.content_collection::text='categories'
      AND NEW.document_id>0 AND NEW.physical_key='categories:'||NEW.document_id::text
      AND NEW.operation_fingerprint={op} AND NEW.data_fingerprint={data}) IS NOT TRUE THEN
    RAISE EXCEPTION 'Synthetic atomic provenance mismatch' USING ERRCODE='23514';
  END IF;
  IF ntc_review.consume_synthetic_review({batch},{decision},{executor_s}) <> 'synthetic-receipt' THEN
    RAISE EXCEPTION 'Synthetic receipt missing' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$body$;
REVOKE ALL ON FUNCTION ntc_review.atomic_synthetic_provenance() FROM PUBLIC;
RESET ROLE;
CREATE TRIGGER atomic_synthetic_provenance AFTER INSERT ON public.import_provenance
FOR EACH ROW EXECUTE FUNCTION ntc_review.atomic_synthetic_provenance();
COMMIT;
'''
(p/'atomic-bridge.sql').write_text(seed)
PY
cat > "$P/atomic-runner.mjs" <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { createContentCollections } from './content-model.mjs';
import { fingerprint } from './payload-contract.mjs';
import { projectPersistedDocument } from './persisted-projection.mjs';
import { classifyManagedDraft } from './institutional-import.mjs';
import { provenanceCollection } from './provenance-proof.mjs';

assert.equal(process.argv.length, 2);
const f = JSON.parse(readFileSync(new URL('./fixture.json', import.meta.url), 'utf8'));
const data = { ...f.operation.fields, owner: 1 };
assert.equal(fingerprint(data), f.dataFingerprint);
const expected = { id: f.operation.id, collection: 'categories', lookup: f.operation.lookup, operationFingerprint: f.operationFingerprint, dataFingerprint: f.dataFingerprint };
const schema = createContentCollections();
const opts = { depth: 0, overrideAccess: true, draft: true };
const payload = await getPayload({ config });
const independent = new pg.Client({ connectionString: process.env.NTC_CMS_ATOMIC_DATABASE_URL, connectionTimeoutMillis: 5000 });
let stage = 'connect';
const count = async (collection, versions = false) => (await (versions ? payload.findVersions({collection, limit:1, overrideAccess:true}) : payload.find({ collection, limit:1, depth:0, overrideAccess:true, ...(collection==='categories'?{draft:true}:{}) }))).totalDocs;
const receipts = async () => (await independent.query('SELECT batch_fingerprint, decision_fingerprint, executor, authorized, recorded_at::text FROM ntc_review.proof_receipts')).rows;
const counts = async () => [await count('categories'), await count('categories',true), await count(provenanceCollection), (await receipts()).length];
const find = async (collection, field, value, req) => {
  const result = await payload.find({collection, depth:0, overrideAccess:true, limit:2, ...(collection==='categories'?{draft:true}:{}), where:{[field]:{equals:value}}, ...(req?{req}:{})});
  assert.equal(result.docs.length,result.totalDocs);
  return result.docs;
};
async function verify(req) {
  const docs=await find('categories','slug',data.slug,req);
  const rows=await find(provenanceCollection,'logicalKey',expected.id,req);
  assert.equal(docs.length,1); assert.equal(rows.length,1);
  const d=projectPersistedDocument('categories',docs[0],schema); const r=rows[0];
  assert.deepEqual(d.projectedData,data);
  assert.equal(classifyManagedDraft(expected,[d],[{id:r.logicalKey,collection:r.contentCollection,documentId:r.documentId,operationFingerprint:r.operationFingerprint,dataFingerprint:r.dataFingerprint}]),'same-candidate');
  const reverse=await find(provenanceCollection,'physicalKey',`categories:${d.id}`,req);
  assert.equal(reverse.length,1); assert.equal(reverse[0].id,r.id);
  return { docId:d.id, rowId:r.id };
}
async function write(mode) {
  const tx=await payload.db.beginTransaction(); assert.ok(tx!=null);
  const req={transactionID:tx}; let observed;
  try {
    const doc=await payload.create({collection:'categories',...opts,req,data:{...data,_status:'draft'}});
    assert.deepEqual(projectPersistedDocument('categories',doc,schema).projectedData,data);
    if(mode==='before') throw new Error('Injected before provenance');
    await payload.create({collection:provenanceCollection,depth:0,overrideAccess:true,req,data:{logicalKey:expected.id,physicalKey:`categories:${doc.id}`,contentCollection:'categories',documentId:doc.id,operationFingerprint:mode==='mismatch'?'0'.repeat(64):expected.operationFingerprint,dataFingerprint:expected.dataFingerprint}});
    observed=await verify(req);
    // The trigger has completed, but an independent connection must see no receipt.
    assert.equal((await receipts()).length,0);
    if(mode==='after') throw new Error('Injected after receipt');
  } catch(error) {
    try {await payload.db.rollbackTransaction(tx);} catch(rollback) {throw new AggregateError([error,rollback],'Rollback unknown');}
    throw error;
  }
  try {await payload.db.commitTransaction(tx);} catch(error) {throw new Error('Commit unknown; do not retry',{cause:error});}
  assert.deepEqual(await verify(),observed);
  return observed;
}
function containsState(error, code) {
  const pending=[error], seen=new Set();
  while(pending.length) {const e=pending.pop();if(!e||typeof e!=='object'||seen.has(e))continue;seen.add(e);if(e.code===code)return true;if(e.cause)pending.push(e.cause);if(Array.isArray(e.errors))pending.push(...e.errors);}
  return false;
}
try {
  await independent.connect();
  const privilege=(await independent.query("SELECT has_function_privilege(current_user,'ntc_review.consume_synthetic_review(text,text,uuid)','EXECUTE') AS consume, has_table_privilege(current_user,'ntc_review.proof_receipts','INSERT') AS insert_receipt, has_table_privilege(current_user,'ntc_review.proof_receipts','UPDATE') AS update_receipt, has_table_privilege(current_user,'ntc_review.proof_receipts','DELETE') AS delete_receipt")).rows[0];
  assert.deepEqual(privilege,{consume:false,insert_receipt:false,update_receipt:false,delete_receipt:false});
  assert.equal(await count('users'),0); assert.deepEqual(await counts(),[0,0,0,0]);
  const owner=await payload.create({collection:'users',overrideAccess:true,disableVerificationEmail:true,data:{email:'atomic-proof@example.invalid',password:randomBytes(32).toString('hex'),role:'author',status:'active'}});
  assert.equal(owner.id,1,'Fresh fixture requires first owner ID');
  stage='rollback before receipt'; await assert.rejects(write('before'),/Injected before provenance/); assert.deepEqual(await counts(),[0,0,0,0]);
  console.log('ROLLBACK ANTES DA PROVENIENCIA: 0 documentos, versoes, proveniencias e recibos');
  stage='wrong operation fingerprint'; await assert.rejects(write('mismatch'),e=>containsState(e,'23514')); assert.deepEqual(await counts(),[0,0,0,0]);
  console.log('FINGERPRINT DIVERGENTE: SQLSTATE 23514; rollback integral');
  stage='rollback after receipt'; await assert.rejects(write('after'),/Injected after receipt/); assert.deepEqual(await counts(),[0,0,0,0]);
  console.log('ROLLBACK APOS RECIBO: 0 documentos, versoes, proveniencias e recibos');
  stage='commit'; const committed=await write('commit'); const snapshot=await counts(); assert.equal(snapshot[0],1); assert.ok(snapshot[1]>=1); assert.equal(snapshot[2],1); assert.equal(snapshot[3],1);
  const rows=await receipts(); assert.equal(rows[0].batch_fingerprint,f.approve.batchFingerprint); assert.equal(rows[0].decision_fingerprint,f.approve.decisionFingerprint); assert.equal(rows[0].executor,'00000000-0000-4000-8000-000000000014'); assert.equal(rows[0].authorized,0);
  assert.deepEqual(await verify(),committed); assert.deepEqual(await counts(),snapshot); assert.deepEqual(await receipts(),rows);
  console.log('COMMIT ATOMICO: 1 documento, versoes, 1 proveniencia, 1 recibo; authorized=0');
  console.log('PROVA ATOMICA PAYLOAD POSTGRESQL APROVADA');
} catch(error) {
  console.error('FAIL_STAGE='+stage+'; ERROR='+(error?.name??'Error')+'; CODE='+(error?.code??'none'));
  if(error?.name==='AssertionError') console.error(String(error.message).slice(0,1500));
  process.exitCode=1;
} finally { await independent.end(); await payload.destroy(); }
JS
node --check "$P/atomic-runner.mjs"
node --check "$P/payload.config.mjs"
cp "$P/atomic-runner.mjs" "$P/payload.config.mjs" "$P/atomic-bridge.sql" "$P/review-consumption-isolated.sql" "$P/fixture.json" "$EVIDENCE/"
(cd "$P"; sha256sum *.mjs *.sql fixture.json package.json package-lock.json import-migrations/*) > "$EVIDENCE/proof-inputs.sha256"
cd "$P"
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
docker_cmd run --detach --pull=never --name "$NAME" --label "ntc.atomic-proof=$RUN" --publish "127.0.0.1:$PORT:5432" --env-file "$WORK/postgres.env" "$IMAGE" > "$EVIDENCE/container-id.txt"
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
CREATE ROLE ntc_review_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ntc_review_reader NOLOGIN;
CREATE ROLE ntc_review_writer NOLOGIN;
CREATE ROLE ntc_review_executor NOLOGIN;
CREATE DATABASE $DB OWNER $DB;
REVOKE ALL ON DATABASE $DB FROM PUBLIC;
COMMENT ON DATABASE $DB IS 'ntc-cms-atomic-disposable-v1';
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
  /usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 NODE_ENV=development NTC_CMS_ATOMIC_PROOF=1 NTC_CMS_ATOMIC_DATABASE_URL="$URL" PAYLOAD_CONFIG_PATH="$P/payload.config.mjs" "$@" > "$WORK/private-command.log" 2>&1 || rc=$?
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
# Existing experimental ledger and consumption SQL, with only the disposable guard adapted.
admin_sql() { docker_cmd exec -i "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U postgres -d "$DB"; }
admin_sql < "$E/cms-migration/review-decision-ledger.sql" > "$EVIDENCE/ledger.log" 2>&1
admin_sql < "$P/review-consumption-isolated.sql" > "$EVIDENCE/consumption.log" 2>&1
admin_sql < "$P/atomic-bridge.sql" > "$EVIDENCE/bridge.log" 2>&1
run_payload "$EVIDENCE/atomic-runner.log" node atomic-runner.mjs
grep -Fxq 'PROVA ATOMICA PAYLOAD POSTGRESQL APROVADA' "$EVIDENCE/atomic-runner.log"
# Verify persisted physical identity and receipt independently through psql, without relying on Payload.
admin_sql <<'SQL' | tee "$EVIDENCE/physical-confirmation.txt"
SELECT (SELECT count(*) FROM public.categories)||'|'||(SELECT count(*) FROM public.import_provenance)||'|'||(SELECT count(*) FROM ntc_review.proof_receipts WHERE authorized=0)||'|'||(SELECT count(*) FROM public.import_provenance p JOIN public.categories c ON p.document_id=c.id WHERE p.logical_key='categories:ledger-proof' AND p.physical_key='categories:'||c.id::text);
SQL
grep -Fxq '1|1|1|1' "$EVIDENCE/physical-confirmation.txt"
unset ADMIN OWNER URL
