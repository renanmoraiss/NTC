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
BASE=$(git -C "$HOME/projects/NTC-Website" rev-parse HEAD)
SOURCE="$HOME/projects/NTC-Website"
cd "$SOURCE"
[[ $(git branch --show-current) == feat/cms-migration-reconciliation && $(git rev-parse HEAD) == "$BASE" && -z $(git status --porcelain=v1 --untracked-files=all) ]]
[[ $(git hash-object experiments/cms-migration/persisted-projection.mjs) == ee76eabd468da90dc465c5719a18a867a6d9d37a ]]
ROOT="$HOME/ntc-quality-evidence/$BASE"
mkdir -p "$ROOT"
EVIDENCE=$(mktemp -d "$ROOT/native-import-real.XXXXXXXX")
WORK=$(mktemp -d "$HOME/projects/ntc-native-import-real.XXXXXXXX")
RUN=$(basename "$WORK")
NAME="$RUN"
IMAGE='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
PORT=15436
DB=ntc_cms_native_import_poc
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
    label=$(docker_cmd inspect --format '{{index .Config.Labels "ntc.native-import"}}' "$NAME" 2>/dev/null)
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
    echo 'IMPORTADOR NATIVO VALIDADO; NENHUM PUSH'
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
# Reuse the exact previously validated private dependency installation (no npm reinstall).
PREVIOUS="$HOME/ntc-quality-evidence/205f3cb8d3345f1f6be4b5f46642a38b429ed630/real-relation-proof.6kD2SSSx"
OLD_PROOF="$HOME/projects/ntc-real-relation-proof.AwAxvHAq/proof"
(cd "$PREVIOUS"; sha256sum -c SHA256SUMS; grep -Fx 'exit_code=0' exit-code.txt; grep -Fx 'cleanup_confirmed=1' exit-code.txt) > "$EVIDENCE/previous-evidence.log"
(cd "$OLD_PROOF"; sha256sum -c "$PREVIOUS/proof-inputs.sha256") > "$EVIDENCE/previous-inputs.log"
[[ -d "$OLD_PROOF/node_modules" && ! -L "$OLD_PROOF/node_modules" ]]
# Export only committed tracked files, never copy .env or ignored content.
mkdir "$WORK/source" "$WORK/proof" "$WORK/proof/import-migrations"
git archive "$BASE" experiments/cms-migration experiments/cms-content experiments/cms-identity experiments/cms-foundation | tar -x -C "$WORK/source"
P="$WORK/proof"
E="$WORK/source/experiments"
cp "$E/cms-foundation/package.template.json" "$P/package.json"
cp "$E/cms-foundation/"{package-lock.json,tsconfig.json} "$P/"
cp "$E/cms-content/content-model.mjs" "$P/"
cp "$E/cms-identity/"{native-identity-boundary.mjs,native-mfa-boundary.mjs} "$P/"
for file in provenance-proof.mjs institutional-import.mjs payload-contract.mjs identity-plan.mjs import-review.mjs persisted-projection.mjs native-import.mjs native-import.integration.mjs media-storage-proof.mjs media-integrity.mjs; do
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
s=s.replace('ntc_cms_provenance_poc','ntc_cms_native_import_poc').replace('ntc-cms-provenance-disposable-v1','ntc-cms-native-import-disposable-v1').replace('NTC_CMS_PROVENANCE_POC','NTC_CMS_NATIVE_IMPORT_PROOF').replace('NTC_CMS_PROVENANCE_DATABASE_URL','NTC_CMS_NATIVE_IMPORT_DATABASE_URL').replace("url.port !== '5432'", "url.port !== '15436' ||\n  !/^[a-f0-9]{64}$/.test(url.password)")
s=s.replace('  env.CI ||','  env.NTC_CMS_PROVENANCE_POC ||\n  env.NTC_CMS_PROVENANCE_DATABASE_URL ||\n  env.RUNNER_ENVIRONMENT ||\n  env.CI ||',1)
dst.write_text(s)
PY
cmp "$P/package-lock.json" "$OLD_PROOF/package-lock.json"
cmp "$P/package.json" "$OLD_PROOF/package.json"
cp -a "$OLD_PROOF/node_modules" "$P/node_modules"
node --check "$P/native-import.mjs"
node --check "$P/native-import.integration.mjs"
(cd "$P"; sha256sum *.mjs package.json package-lock.json import-migrations/*) > "$EVIDENCE/proof-inputs.sha256"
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
docker_cmd run --detach --pull=never --name "$NAME" --label "ntc.native-import=$RUN" --publish "127.0.0.1:$PORT:5432" --env-file "$WORK/postgres.env" "$IMAGE" > "$EVIDENCE/container-id.txt"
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
COMMENT ON DATABASE $DB IS 'ntc-cms-native-import-disposable-v1';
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
  /usr/bin/env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 NODE_ENV=development NTC_CMS_NATIVE_IMPORT_PROOF=1 NTC_CMS_NATIVE_IMPORT_DATABASE_URL="$URL" PAYLOAD_CONFIG_PATH="$P/payload.config.mjs" "$@" > "$WORK/private-command.log" 2>&1 || rc=$?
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
run_payload "$EVIDENCE/native-import.log" node native-import.integration.mjs
grep -Fxq 'IMPORTADOR NATIVO APROVADO; IMPORTACOES INSTITUCIONAIS=0' "$EVIDENCE/native-import.log"
unset ADMIN OWNER URL
