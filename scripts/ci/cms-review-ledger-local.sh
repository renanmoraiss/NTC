#!/usr/bin/env bash
# Disposable synthetic audit proof. No published port, host DB, mounts or institutional writes.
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
EVIDENCE=$(mktemp -d "$HOME/ntc-quality-evidence/$BASE/review-ledger-real.XXXXXXXX")
WORK=$(mktemp -d "$HOME/projects/ntc-review-ledger.XXXXXXXX")
NAME=$(basename "$WORK")
DB=ntc_review_ledger_poc
started=0
baseline=0
cleaned=0
printf 'commit=%s\nscope=synthetic-review-only\n' "$BASE" > "$EVIDENCE/commit.txt"
echo "Evidencias: $EVIDENCE"
docker_cmd() { sudo -- /usr/bin/docker --host unix:///var/run/docker.sock "$@"; }
finish() {
  local rc=$? label containers
  trap - EXIT
  set +e
  if ((started)); then
    label=$(docker_cmd inspect --format '{{index .Config.Labels "ntc.review-ledger"}}' "$NAME" 2>/dev/null)
    if [[ "$label" == "$NAME" ]]; then
      docker_cmd rm -fv "$NAME" >> "$EVIDENCE/cleanup.log" 2>&1 || rc=1
    else
      echo 'Container identity not confirmed; manual inspection required' >> "$EVIDENCE/cleanup.log"
      rc=1
    fi
  fi
  rm -f -- "$WORK/postgres.env" "$WORK/provision.log"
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
    echo 'LEDGER EDITORIAL REAL APROVADO; AUTORIZACOES DE IMPORTACAO=0'
  else
    echo 'INTERROMPIDO: preserve evidencias, nao repetir automaticamente.'
  fi
  echo "Evidencias: $EVIDENCE"
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Generate candidates using the actual compiler, model and editorial decision service.
/usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 node "$FOLDER/review-decision-ledger-fixture.mjs" > "$WORK/fixture.json"
sha256sum "$FOLDER/review-decision-ledger.sql" "$FOLDER/review-decision-ledger-fixture.mjs" "$FOLDER/import-authorization.mjs" > "$EVIDENCE/inputs.sha256"
python3 - "$WORK" <<'PY'
import json, pathlib, sys
w=pathlib.Path(sys.argv[1]); f=json.loads((w/'fixture.json').read_text())
def q(s): return "'"+s.replace("'","''")+"'"
def sql(name, text): (w/(name+'.sql')).write_text(text+'\n')
def call(c): return 'SELECT ntc_review.record_candidate('+q(json.dumps(c,ensure_ascii=True,separators=(',',':')))+'::jsonb);'
a=f['approve']; b=f['reject']; s=f['self']
assert a['batchFingerprint']==b['batchFingerprint']==s['batchFingerprint']
assert a['reviewer']['accountId']!=f['proposer']==s['reviewer']['accountId']
assert all(c['authorized']==0 and c['readyForImport'] is False for c in (a,b,s))
sql('seed','INSERT INTO ntc_review.submissions VALUES ('+q(a['batchFingerprint'])+','+q(f['proposer'])+');')
sql('approve',call(a)); sql('reject',call(b)); sql('self',call(s))
sql('rollback','BEGIN;\n'+call(a)+'\nROLLBACK;')
sql('invalid',call(dict(a,authorized=1)))
sql('collision',call(dict(a,decision='reject')))
sql('unknown',call(dict(a,batchFingerprint='f'*64)))
sql('direct-insert',"INSERT INTO ntc_review.submissions VALUES (repeat('b',64),'00000000-0000-4000-8000-000000000099');")
sql('direct-update',"UPDATE ntc_review.decisions SET decision='reject';")
sql('direct-delete','DELETE FROM ntc_review.decisions;')
sql('direct-truncate','TRUNCATE ntc_review.decisions;')
sql('direct-select','SELECT count(*) FROM ntc_review.decisions;')
sql('reader-call',call(a))
sql('count','SELECT count(*) FROM ntc_review.decisions;')
sql('audit',"SELECT count(*) || '|' || count(*) FILTER (WHERE decision='approve') || '|' || count(*) FILTER (WHERE decision='reject') || '|' || count(*) FILTER (WHERE reviewer<>submitted_by AND candidate->'authorized'='0'::jsonb AND candidate->'readyForImport'='false'::jsonb) FROM ntc_review.decisions;")
# Exact row equality and original timestamps must hold on replay.
sql('snapshot',"SELECT decision_fingerprint || '|' || recorded_at::text || '|' || encode(sha256(convert_to(candidate::text,'UTF8')),'hex') FROM ntc_review.decisions ORDER BY decision_fingerprint;")
PY
sudo -v
[[ -z $(docker_cmd ps -aq) ]]
docker_cmd image inspect "$IMAGE" >/dev/null
docker_cmd volume ls -q | LC_ALL=C sort > "$EVIDENCE/volumes-before.txt"
baseline=1
ADMIN=$(openssl rand -hex 32)
WRITER=$(openssl rand -hex 32)
READER=$(openssl rand -hex 32)
printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_INITDB_ARGS=--auth-host=scram-sha-256\n' "$ADMIN" > "$WORK/postgres.env"
started=1
docker_cmd run --detach --pull=never --network none --name "$NAME" --label "ntc.review-ledger=$NAME" --env-file "$WORK/postgres.env" "$IMAGE" > "$EVIDENCE/container-id.txt"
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
CREATE DATABASE $DB OWNER ntc_review_owner;
REVOKE ALL ON DATABASE $DB FROM PUBLIC;
GRANT CONNECT ON DATABASE $DB TO ntc_review_writer, ntc_review_reader;
COMMENT ON DATABASE $DB IS 'ntc-review-ledger-disposable-v1';
SQL
then echo 'Disposable provisioning failed (private diagnostic omitted)'; exit 1; fi
rm -f "$WORK/provision.log"
admin "$DB" < "$FOLDER/review-decision-ledger.sql" > "$EVIDENCE/schema.log" 2>&1
admin "$DB" < "$WORK/seed.sql" > "$EVIDENCE/seed.log" 2>&1
# Actual SCRAM logins inside the isolated container, not a superuser SET ROLE approximation.
query() {
  local who=$1 pass=$2 file=$3
  docker_cmd exec -i -e "PGPASSWORD=$pass" "$NAME" psql -X -w -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U "$who" -d "$DB" < "$WORK/$file.sql"
}
writer() { query ntc_review_writer "$WRITER" "$1"; }
reader() { query ntc_review_reader "$READER" "$1"; }
expect_error() {
  local who=$1 file=$2 state=$3 rc=0
  "$who" "$file" > "$EVIDENCE/deny-$who-$file.log" 2>&1 || rc=$?
  [[ $rc == 3 ]]
  grep -Eq "ERROR: +$state:" "$EVIDENCE/deny-$who-$file.log"
}
[[ $(reader count) == 0 ]]
[[ $(writer rollback) == recorded ]]
[[ $(reader count) == 0 ]]
echo 'ROLLBACK: nenhuma decisao residual' | tee "$EVIDENCE/result.log"
# Independent connections, no automatic retries; exactly one durable event.
pids=()
for i in $(seq 1 8); do
  writer approve > "$EVIDENCE/concurrent-$i.log" 2>&1 &
  pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
[[ $failed == 0 ]]
[[ $(grep -hxc recorded "$EVIDENCE"/concurrent-*.log | awk '{s+=$1}END{print s}') == 1 ]]
[[ $(grep -hxc replay "$EVIDENCE"/concurrent-*.log | awk '{s+=$1}END{print s}') == 7 ]]
[[ $(reader count) == 1 ]]
echo 'CONCORRENCIA: 8 conexoes, 1 registro, 7 replays' | tee -a "$EVIDENCE/result.log"
reader snapshot > "$EVIDENCE/before-replay.txt"
[[ $(writer approve) == replay ]]
reader snapshot > "$EVIDENCE/after-replay.txt"
cmp "$EVIDENCE/before-replay.txt" "$EVIDENCE/after-replay.txt"
expect_error writer self 42501
expect_error writer invalid 22023
expect_error writer unknown 22023
expect_error writer collision 23505
for f in direct-insert direct-update direct-delete direct-truncate direct-select; do expect_error writer "$f" 42501; done
for f in direct-insert direct-update direct-delete direct-truncate reader-call; do expect_error reader "$f" 42501; done
[[ $(writer reject) == recorded ]]
[[ $(writer reject) == replay ]]
reader audit | tee "$EVIDENCE/audit-counts.txt"
grep -Fxq '2|1|1|2' "$EVIDENCE/audit-counts.txt"
echo 'AUDITORIA: 2 eventos distintos, aprovacao e rejeicao; 14 recusas SQLSTATE verificadas; zero autorizacoes' | tee -a "$EVIDENCE/result.log"
reader snapshot > "$EVIDENCE/before-restart.txt"
docker_cmd restart "$NAME" > "$EVIDENCE/restart.log"
ready=0
for i in $(seq 1 60); do
  if docker_cmd exec "$NAME" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[[ $ready == 1 ]]
reader snapshot > "$EVIDENCE/after-restart.txt"
cmp "$EVIDENCE/before-restart.txt" "$EVIDENCE/after-restart.txt"
[[ $(writer approve) == replay && $(writer reject) == replay && $(reader count) == 2 ]]
echo 'PERSISTENCIA: eventos e timestamps preservados apos restart' | tee -a "$EVIDENCE/result.log"
unset ADMIN WRITER READER
