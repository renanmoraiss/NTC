#!/usr/bin/env bash
# Disposable synthetic consumption proof. No published port, host DB, mounts or institutional writes.
set -euo pipefail
umask 077
[[ $# == 0 && $(id -u) != 0 && $(uname -s) == Linux ]]
[[ -z "${CI:-}${GITHUB_ACTIONS:-}${VERCEL:-}${RUNNER_ENVIRONMENT:-}${DOCKER_HOST:-}${DOCKER_CONTEXT:-}" ]]
[[ $(uname -r | tr '[:upper:]' '[:lower:]') == *microsoft* ]]
export PATH="$HOME/.local/opt/node-v24.23.0-linux-x64/bin:/usr/bin:/bin"
[[ $(node -v) == v24.23.0 ]]
ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
cd "$ROOT"
BASE=$(git rev-parse HEAD)
[[ -z $(git status --porcelain=v1 --untracked-files=all) ]]
FOLDER=experiments/cms-migration
IMAGE='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
mkdir -p "$HOME/ntc-quality-evidence/$BASE"
EVIDENCE=$(mktemp -d "$HOME/ntc-quality-evidence/$BASE/review-consumption-real.XXXXXXXX")
WORK=$(mktemp -d "$HOME/projects/ntc-review-consumption.XXXXXXXX")
NAME=$(basename "$WORK")
DB=ntc_review_consume_poc
started=0
baseline=0
cleaned=0
printf 'commit=%s\nscope=synthetic-consumption-only\n' "$BASE" > "$EVIDENCE/commit.txt"
echo "Evidencias: $EVIDENCE"
docker_cmd() { sudo -- /usr/bin/docker --host unix:///var/run/docker.sock "$@"; }
finish() {
  local rc=$? label containers
  trap - EXIT
  set +e
  if ((started)); then
    label=$(docker_cmd inspect --format '{{index .Config.Labels "ntc.review-consumption"}}' "$NAME" 2>/dev/null)
    if [[ "$label" == "$NAME" ]]; then
      docker_cmd rm -fv "$NAME" >> "$EVIDENCE/cleanup.log" 2>&1 || rc=1
    else
      echo 'Container identity not confirmed; manual inspection required' >> "$EVIDENCE/cleanup.log"
      rc=1
    fi
  fi
  rm -f -- "$WORK/postgres.env" "$WORK/provision.log" "$WORK/barrier.fifo"
  if ((baseline)); then
    if docker_cmd volume ls -q | LC_ALL=C sort > "$EVIDENCE/volumes-after.txt" && containers=$(docker_cmd ps -aq) && [[ -z "$containers" ]] && cmp -s "$EVIDENCE/volumes-before.txt" "$EVIDENCE/volumes-after.txt"; then
      cleaned=1
      echo 'CLEANUP APROVADO: nenhum container ou volume residual' | tee -a "$EVIDENCE/cleanup.log"
    else
      rc=1
    fi
  fi
  [[ $(git rev-parse HEAD) == "$BASE" && -z $(git status --porcelain=v1 --untracked-files=all) ]] || rc=1
  ((cleaned)) || rc=1
  printf 'exit_code=%s\ncleanup_confirmed=%s\n' "$rc" "$cleaned" > "$EVIDENCE/exit-code.txt"
  if ! (set -e; cd "$EVIDENCE"; find . -type f ! -name SHA256SUMS -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS; sha256sum -c SHA256SUMS); then rc=1; fi
  if ((rc == 0)); then
    echo 'CONSUMO SINTETICO REAL APROVADO; AUTORIZACOES DE IMPORTACAO=0'
  else
    echo 'INTERROMPIDO: preserve evidencias, nao repetir automaticamente.'
  fi
  echo "Evidencias: $EVIDENCE"
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Generate candidates from the already reviewed compiler and editorial service.
/usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 node "$FOLDER/review-decision-ledger-fixture.mjs" > "$WORK/fixture.json"
sha256sum "$FOLDER/review-decision-ledger.sql" "$FOLDER/review-decision-ledger-fixture.mjs" "$FOLDER/import-authorization.mjs" "$FOLDER/review-consumption-proof.sql" scripts/ci/cms-review-consumption-local.sh > "$EVIDENCE/inputs.sha256"
python3 - "$WORK" <<'PYFIXTURE'
import json, pathlib, sys
w=pathlib.Path(sys.argv[1]); f=json.loads((w/'fixture.json').read_text())
def q(s): return "'"+s.replace("'","''")+"'"
def sql(name, text): (w/(name+'.sql')).write_text(text+'\n')
def call(c): return 'SELECT ntc_review.record_candidate('+q(json.dumps(c,ensure_ascii=True,separators=(',',':')))+'::jsonb);'
a=f['approve']; b=f['reject']; reviewer=a['reviewer']['accountId']; proposer=f['proposer']
executor='00000000-0000-4000-8000-000000000014'
rs='00000000-0000-4000-8000-000000000013'; es='00000000-0000-4000-8000-000000000015'; ps='00000000-0000-4000-8000-000000000016'
batch=a['batchFingerprint']; decision=a['decisionFingerprint']
assert a['batchFingerprint']==b['batchFingerprint'] and reviewer!=proposer!=executor!=reviewer
assert a['reviewer']['securityVersion']=='1' and a['reviewer']['role']=='editor'
assert all(c['authorized']==0 and c['readyForImport'] is False for c in (a,b))
def consume(batch_key=batch, decision_key=decision, sid=es):
    return 'SELECT ntc_review.consume_synthetic_review('+','.join(map(q,[batch_key,decision_key,sid]))+');'
def account(id,role): return '('+q(id)+','+q(role)+",'active',1)"
def session(id,account_id): return '('+q(id)+','+q(account_id)+",1,'mfa',NULL,clock_timestamp()+interval '30 minutes',clock_timestamp()+interval '30 minutes')"
sql('seed','INSERT INTO ntc_review.submissions VALUES ('+q(batch)+','+q(proposer)+');\nINSERT INTO ntc_review.proof_accounts VALUES '+','.join([account(proposer,'author'),account(reviewer,'editor'),account(executor,'administrator')])+';\nINSERT INTO ntc_review.proof_sessions VALUES '+','.join([session(rs,reviewer),session(es,executor),session(ps,proposer)])+';')
sql('bind','INSERT INTO ntc_review.proof_review_sessions VALUES ('+q(decision)+','+q(rs)+');')
sql('approve',call(a)); sql('reject',call(b)); sql('consume',consume()); sql('rollback','BEGIN;\n'+consume()+'\nROLLBACK;')
sql('wrong-batch',consume('f'*64)); sql('wrong-decision',consume(decision_key='f'*64)); sql('self-reviewer',consume(sid=rs)); sql('self-proposer',consume(sid=ps)); sql('unknown-session',consume(sid='00000000-0000-4000-8000-000000000099'))
sql('count','SELECT count(*) FROM ntc_review.proof_receipts;')
sql('snapshot',"SELECT batch_fingerprint || '|' || decision_fingerprint || '|' || executor::text || '|' || recorded_at::text || '|' || authorized FROM ntc_review.proof_receipts ORDER BY batch_fingerprint;")
sql('audit',"SELECT count(*) || '|' || count(*) FILTER (WHERE authorized=0) FROM ntc_review.proof_receipts;")
sql('revoke-reviewer','UPDATE ntc_review.proof_sessions SET revoked_at=clock_timestamp() WHERE id='+q(rs)+';')
sql('unrevoke-reviewer','UPDATE ntc_review.proof_sessions SET revoked_at=NULL WHERE id='+q(rs)+';')
sql('revoke-executor','UPDATE ntc_review.proof_sessions SET revoked_at=clock_timestamp() WHERE id='+q(es)+';')
sql('unrevoke-executor','UPDATE ntc_review.proof_sessions SET revoked_at=NULL WHERE id='+q(es)+';')
sql('expire-executor',"UPDATE ntc_review.proof_sessions SET idle_expires_at=clock_timestamp()-interval '1 minute' WHERE id="+q(es)+';')
sql('restore-expiry',"UPDATE ntc_review.proof_sessions SET idle_expires_at=clock_timestamp()+interval '30 minutes' WHERE id="+q(es)+';')
sql('no-mfa',"UPDATE ntc_review.proof_sessions SET assurance='password' WHERE id="+q(rs)+';')
sql('restore-mfa',"UPDATE ntc_review.proof_sessions SET assurance='mfa' WHERE id="+q(rs)+';')
sql('change-version','UPDATE ntc_review.proof_accounts SET security_version=2 WHERE id='+q(reviewer)+';')
sql('restore-version','UPDATE ntc_review.proof_accounts SET security_version=1 WHERE id='+q(reviewer)+';')
sql('demote-executor',"UPDATE ntc_review.proof_accounts SET role='editor' WHERE id="+q(executor)+';')
sql('restore-role',"UPDATE ntc_review.proof_accounts SET role='administrator' WHERE id="+q(executor)+';')
sql('suspend-reviewer',"UPDATE ntc_review.proof_accounts SET status='suspended' WHERE id="+q(reviewer)+';')
sql('restore-status',"UPDATE ntc_review.proof_accounts SET status='active' WHERE id="+q(reviewer)+';')
sql('expire-decision',"UPDATE ntc_review.decisions SET recorded_at=clock_timestamp()-interval '11 minutes' WHERE decision_fingerprint="+q(decision)+';')
sql('fresh-decision',"UPDATE ntc_review.decisions SET recorded_at=clock_timestamp() WHERE decision_fingerprint="+q(decision)+';')
sql('direct-insert',"INSERT INTO ntc_review.proof_receipts(batch_fingerprint,decision_fingerprint,executor) VALUES ("+','.join(map(q,[batch,decision,executor]))+");")
sql('direct-update','UPDATE ntc_review.proof_receipts SET authorized=1;')
sql('direct-delete','DELETE FROM ntc_review.proof_receipts;')
sql('direct-truncate','TRUNCATE ntc_review.proof_receipts;')
sql('direct-select','SELECT count(*) FROM ntc_review.proof_receipts;')
sql('direct-session','UPDATE ntc_review.proof_sessions SET revoked_at=NULL;')
sql('wrong-isolation','BEGIN ISOLATION LEVEL REPEATABLE READ;\n'+consume()+'\nCOMMIT;')
sql('hold',"SET application_name='ntc-consume-holder'; SET idle_in_transaction_session_timeout='120s'; BEGIN; SELECT batch_fingerprint FROM ntc_review.submissions WHERE batch_fingerprint="+q(batch)+' FOR UPDATE;')
sql('hold-revoke',"SET application_name='ntc-consume-holder'; SET idle_in_transaction_session_timeout='120s'; BEGIN; UPDATE ntc_review.proof_sessions SET revoked_at=clock_timestamp() WHERE id="+q(rs)+';')
PYFIXTURE
sudo -v
[[ -z $(docker_cmd ps -aq) ]]
docker_cmd image inspect "$IMAGE" >/dev/null
docker_cmd volume ls -q | LC_ALL=C sort > "$EVIDENCE/volumes-before.txt"
baseline=1
ADMIN=$(openssl rand -hex 32)
WRITER=$(openssl rand -hex 32)
READER=$(openssl rand -hex 32)
EXECUTOR=$(openssl rand -hex 32)
printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_INITDB_ARGS=--auth-host=scram-sha-256\n' "$ADMIN" > "$WORK/postgres.env"
started=1
docker_cmd run --detach --pull=never --network none --name "$NAME" --label "ntc.review-consumption=$NAME" --env-file "$WORK/postgres.env" "$IMAGE" > "$EVIDENCE/container-id.txt"
rm -f "$WORK/postgres.env"
[[ -z $(docker_cmd port "$NAME") ]]
ready=0
for i in $(seq 1 60); do
  if docker_cmd exec "$NAME" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[[ $ready == 1 ]]
admin() { docker_cmd exec -i "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U postgres -d "$1"; }
if ! admin postgres > "$WORK/provision.log" 2>&1 <<SQL
CREATE ROLE ntc_review_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ntc_review_writer LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$WRITER';
CREATE ROLE ntc_review_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$READER';
CREATE ROLE ntc_review_executor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$EXECUTOR';
CREATE DATABASE $DB OWNER ntc_review_owner;
REVOKE ALL ON DATABASE $DB FROM PUBLIC;
GRANT CONNECT ON DATABASE $DB TO ntc_review_writer, ntc_review_reader, ntc_review_executor;
CREATE DATABASE ntc_review_reject_poc OWNER ntc_review_owner;
REVOKE ALL ON DATABASE ntc_review_reject_poc FROM PUBLIC;
GRANT CONNECT ON DATABASE ntc_review_reject_poc TO ntc_review_writer, ntc_review_reader, ntc_review_executor;
COMMENT ON DATABASE $DB IS 'ntc-review-consumption-disposable-v1';
COMMENT ON DATABASE ntc_review_reject_poc IS 'ntc-review-consumption-disposable-v1';
SQL
then echo 'Disposable provisioning failed (private diagnostic omitted)'; exit 1; fi
rm -f "$WORK/provision.log"
# The second disposable database tests veto and expiration without touching the positive case.
for db in "$DB" ntc_review_reject_poc; do
  admin "$db" < "$FOLDER/review-decision-ledger.sql" > "$EVIDENCE/schema-$db.log" 2>&1
  admin "$db" < "$FOLDER/review-consumption-proof.sql" >> "$EVIDENCE/schema-$db.log" 2>&1
  admin "$db" < "$WORK/seed.sql" > "$EVIDENCE/seed-$db.log" 2>&1
done
query() {
  local who=$1 pass=$2 file=$3
  docker_cmd exec -i -e "PGPASSWORD=$pass" -e "PGAPPNAME=ntc-consume-$who" -e 'PGOPTIONS=-c statement_timeout=90000 -c lock_timeout=80000' "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U "$who" -d "$DB" < "$WORK/$file.sql"
}
writer() { query ntc_review_writer "$WRITER" "$1"; }
reader() { query ntc_review_reader "$READER" "$1"; }
executor() { query ntc_review_executor "$EXECUTOR" "$1"; }
fixture_update() { admin "$DB" < "$WORK/$1.sql" >> "$EVIDENCE/fixture-mutations.log" 2>&1; }
expect_error() {
  local who=$1 file=$2 state=$3 tag=${4:-$2} message=${5:-} rc=0
  local log="$EVIDENCE/deny-$who-$tag.log"
  "$who" "$file" > "$log" 2>&1 || rc=$?
  [[ $rc == 3 ]]
  grep -Eq "ERROR: +$state:" "$log"
  if [[ -n "$message" ]]; then grep -Fq "$message" "$log"; fi
}
# Actual PostgreSQL lock barrier. A successful query or a sleep alone is not evidence.
start_holder() {
  local file=$1 tag=$2 state wait_ready=0
  mkfifo "$WORK/barrier.fifo"
  exec 9<> "$WORK/barrier.fifo"
  admin "$DB" < "$WORK/barrier.fifo" > "$EVIDENCE/holder-$tag.log" 2>&1 &
  holder=$!
  cat "$WORK/$file.sql" >&9
  for i in $(seq 1 120); do
    state=$(admin "$DB" <<'SQL'
SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='ntc-consume-holder' AND state='idle in transaction' AND (query LIKE '%FOR UPDATE%' OR query LIKE '%UPDATE ntc_review.proof_sessions%');
SQL
)
    if [[ $state == 1 ]]; then wait_ready=1; break; fi
    kill -0 "$holder"
    sleep 0.2
  done
  [[ $wait_ready == 1 ]]
}
await_blocked() {
  local expected=$1 tag=$2 blocked=0
  for i in $(seq 1 120); do
    blocked=$(admin "$DB" <<'SQL'
SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='ntc-consume-ntc_review_executor' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0;
SQL
)
    if [[ $blocked == "$expected" ]]; then break; fi
    sleep 0.2
  done
  printf '%s\n' "$blocked" > "$EVIDENCE/blocked-$tag.txt"
  [[ $blocked == "$expected" ]]
}
release_holder() {
  printf 'COMMIT;\n\\q\n' >&9
  exec 9>&-
  wait "$holder"
  rm -- "$WORK/barrier.fifo"
}
PRIMARY=$DB
for DB in "$PRIMARY" ntc_review_reject_poc; do
  [[ $(writer approve) == recorded ]]
  admin "$DB" < "$WORK/bind.sql" >> "$EVIDENCE/seed-$DB.log" 2>&1
  [[ $(reader count) == 0 ]]
done
# Negative case in an independently initialized disposable database. Privileged fixture
# timestamp modification is not an operation exposed to ordinary roles.
DB=ntc_review_reject_poc
# Hold an uncommitted revocation. The consumer must wait for the session row,
# then re-read the committed revoked state and return no receipt.
start_holder hold-revoke revocation
(rc=0; executor consume > "$EVIDENCE/revocation-race.log" 2>&1 || rc=$?; printf '%s\n' "$rc" > "$EVIDENCE/revocation-race.exit") &
revocation_pid=$!
await_blocked 1 revocation
release_holder
wait "$revocation_pid"
[[ $(cat "$EVIDENCE/revocation-race.exit") == 3 ]]
grep -Eq 'ERROR: +42501:' "$EVIDENCE/revocation-race.log"
grep -Fq 'Proof authority unavailable' "$EVIDENCE/revocation-race.log"
[[ $(reader count) == 0 ]]
echo 'REVOGACAO CONCORRENTE: bloqueio real, releitura e recusa sem recibo' | tee "$EVIDENCE/result.log"
fixture_update unrevoke-reviewer
fixture_update expire-decision
expect_error executor consume 42501 expired-decision 'Proof authority unavailable'
fixture_update fresh-decision
[[ $(writer reject) == recorded ]]
expect_error executor consume 42501 committed-rejection 'Rejected batch'
[[ $(reader count) == 0 ]]
echo 'VETO E EXPIRACAO: decisao expirada e rejeicao persistida impedem recibo' | tee -a "$EVIDENCE/result.log"
DB=$PRIMARY
expect_error executor wrong-batch 22023
expect_error executor wrong-decision 42501
expect_error executor self-reviewer 42501
expect_error executor self-proposer 42501
expect_error executor unknown-session 42501
expect_error executor wrong-isolation 22023
for case in revoke-reviewer revoke-executor expire-executor no-mfa change-version demote-executor suspend-reviewer; do
  case "$case" in
    revoke-reviewer) restore=unrevoke-reviewer;;
    revoke-executor) restore=unrevoke-executor;;
    expire-executor) restore=restore-expiry;;
    no-mfa) restore=restore-mfa;;
    change-version) restore=restore-version;;
    demote-executor) restore=restore-role;;
    suspend-reviewer) restore=restore-status;;
  esac
  fixture_update "$case"
  expect_error executor consume 42501 "$case" 'Proof authority unavailable'
  [[ $(reader count) == 0 ]]
  fixture_update "$restore"
done
echo 'REVALIDACAO: sete estados invalidos e seis solicitacoes invalidas recusados' | tee -a "$EVIDENCE/result.log"
for who in writer reader; do expect_error "$who" consume 42501; done
expect_error executor approve 42501
for who in writer reader executor; do
  for op in direct-insert direct-update direct-delete direct-truncate direct-session; do expect_error "$who" "$op" 42501; done
done
for who in writer executor; do expect_error "$who" direct-select 42501; done
[[ $(executor rollback) == synthetic-receipt ]]
[[ $(reader count) == 0 ]]
echo 'ROLLBACK: nenhum recibo residual' | tee -a "$EVIDENCE/result.log"
# Eight real overlapping lock waits on the same submission, not just parallel processes.
start_holder hold consumption
pids=()
for i in $(seq 1 8); do
  (rc=0; executor consume > "$EVIDENCE/concurrent-$i.log" 2>&1 || rc=$?; printf '%s\n' "$rc" > "$EVIDENCE/concurrent-$i.exit") &
  pids+=("$!")
done
await_blocked 8 consumption
release_holder
for pid in "${pids[@]}"; do wait "$pid"; done
created=0; denied=0
for i in $(seq 1 8); do
  rc=$(cat "$EVIDENCE/concurrent-$i.exit")
  if [[ $rc == 0 ]]; then
    grep -Fxq synthetic-receipt "$EVIDENCE/concurrent-$i.log"
    created=$((created+1))
  else
    [[ $rc == 3 ]]
    grep -Eq 'ERROR: +23514:' "$EVIDENCE/concurrent-$i.log"
    grep -Fq 'Proof already consumed' "$EVIDENCE/concurrent-$i.log"
    denied=$((denied+1))
  fi
done
[[ $created == 1 && $denied == 7 && $(reader count) == 1 ]]
echo 'CONCORRENCIA: 8 bloqueios reais, 1 recibo, 7 consumos repetidos recusados' | tee -a "$EVIDENCE/result.log"
reader snapshot > "$EVIDENCE/before-replay.txt"
expect_error executor consume 23514 repeated 'Proof already consumed'
reader snapshot > "$EVIDENCE/after-replay.txt"
cmp "$EVIDENCE/before-replay.txt" "$EVIDENCE/after-replay.txt"
# Later rejection is a historical veto for future attempts, not a deletion of a committed receipt.
[[ $(writer reject) == recorded ]]
expect_error executor consume 42501 later-rejection 'Rejected batch'
reader snapshot > "$EVIDENCE/after-rejection.txt"
cmp "$EVIDENCE/before-replay.txt" "$EVIDENCE/after-rejection.txt"
reader audit | tee "$EVIDENCE/audit-counts.txt"
grep -Fxq '1|1' "$EVIDENCE/audit-counts.txt"
# Keep the original receipt after restart, and the separate veto database empty.
docker_cmd restart "$NAME" > "$EVIDENCE/restart.log"
ready=0
for i in $(seq 1 60); do
  if docker_cmd exec "$NAME" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[[ $ready == 1 ]]
reader snapshot > "$EVIDENCE/after-restart.txt"
cmp "$EVIDENCE/before-replay.txt" "$EVIDENCE/after-restart.txt"
DB=ntc_review_reject_poc
[[ $(reader count) == 0 ]]
echo 'PERSISTENCIA: recibo original preservado, banco de veto sem recibos, zero autorizacoes' | tee -a "$EVIDENCE/result.log"
unset ADMIN WRITER READER EXECUTOR
