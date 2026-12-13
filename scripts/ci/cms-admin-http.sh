#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077

local_mode=0
if [[ "$#" == 1 && "$1" == --local-docker-poc ]]; then
  if [[ "${NTC_CMS_ADMIN_HTTP_LOCAL:-}" != 1 || -n "${CI:-}${GITHUB_ACTIONS:-}${RUNNER_ENVIRONMENT:-}${RUNNER_OS:-}${GITHUB_SHA:-}${GITHUB_RUN_ID:-}${GITHUB_RUN_ATTEMPT:-}${RUNNER_TEMP:-}${NTC_CMS_ADMIN_HTTP_CI:-}${VERCEL:-}" ||
        "$(uname -s)" != Linux || "$(id -u)" == 0 ]]; then
    echo 'Ambiente HTTP local não autorizado.' >&2
    exit 64
  fi
  local_mode=1
else
  if [[ "${CI:-}" != true || "${GITHUB_ACTIONS:-}" != true ||
        "${RUNNER_ENVIRONMENT:-}" != github-hosted || "${RUNNER_OS:-}" != Linux ||
        "${NTC_CMS_ADMIN_HTTP_CI:-}" != 1 || -n "${VERCEL:-}${NTC_CMS_ADMIN_HTTP_LOCAL:-}" || "$#" != 0 ]]; then
    echo 'Ambiente CMS CI não autorizado.' >&2
    exit 64
  fi
fi

unset DOCKER_HOST DOCKER_CONTEXT
# Nunca herdar parâmetros libpq de uma instalação do mantenedor.
for name in $(compgen -e); do
  if [[ "$name" =~ ^PG ]]; then unset "$name"; fi
done
root="$(cd -- "$(dirname -- "$0")/../.." && pwd -P)"
target="$root/.local/cms-admin"
[[ -f "$target/payload.config.js" && -f "$target/ci-auth-smoke.mjs" && -d "$target/node_modules" ]]
[[ ! -e "$target/.env" ]]
db_port=5432
publish=(--publish 127.0.0.1:5432:5432)
if [[ "$local_mode" == 1 ]]; then
  [[ "$root" == "$HOME/"* && -z "$(git -C "$root" status --porcelain)" ]]
  [[ "$(uname -r | tr '[:upper:]' '[:lower:]')" == *microsoft* ]]
  wslinfo_bin="$(command -v wslinfo || true)"
  if [[ -z "$wslinfo_bin" ]]; then wslinfo_bin=/usr/lib/wsl/wslinfo; fi
  [[ -x "$wslinfo_bin" && "$("$wslinfo_bin" --networking-mode)" == nat ]]
  [[ -z "$(docker --host unix:///var/run/docker.sock ps -aq)" ]]
  db_port=15432
  publish=(--publish 127.0.0.1:15432:5432)
  sha="$(git -C "$root" rev-parse HEAD)"
  [[ "$sha" =~ ^[a-f0-9]{40}$ ]]
  evidence_root="$HOME/ntc-quality-evidence/$sha"
  mkdir -p "$evidence_root"
  evidence="$(mktemp -d "$evidence_root/admin-http-local.XXXXXXXX")"
  report="$evidence/ntc-cms-admin-http-local.txt"
  printf 'CMS Admin HTTP LOCAL (not hosted CI)\nsha=%s\nmode=local-docker\n' "$sha" > "$report"
  echo "Evidências locais (não CI): $evidence"
else
  [[ "${GITHUB_SHA:-}" =~ ^[a-f0-9]{40}$ && "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]
  report="${RUNNER_TEMP:?}/ntc-cms-admin-http.txt"
  printf 'CMS Admin HTTP\nsha=%s\nrun=%s\nattempt=%s\n' "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$report"
fi
[[ -z "$(ss -H -ltn "sport = :$db_port")" ]] || { echo 'Porta experimental ocupada.' >&2; exit 1; }
[[ -z "$(ss -H -ltn 'sport = :3200')" ]] || { echo 'Porta administrativa ocupada.' >&2; exit 1; }
mark() {
  printf '%s\n' "$1" >> "$report"
  printf '%s\n' "$1"
}

image='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
database='ntc_cms_admin_poc'
container=''
server_pid=''
admin_password="$(openssl rand -hex 32)"
owner_password="$(openssl rand -hex 32)"
[[ "$admin_password" =~ ^[a-f0-9]{64}$ && "$owner_password" =~ ^[a-f0-9]{64}$ && "$admin_password" != "$owner_password" ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$admin_password"; fi
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$owner_password"; fi

docker_cmd() {
  docker --host unix:///var/run/docker.sock "$@"
}

cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$server_pid" ]]; then
    if kill -0 -- "-$server_pid" 2>/dev/null; then
      kill -TERM -- "-$server_pid" 2>/dev/null || true
      for _ in $(seq 1 20); do
        if ! kill -0 -- "-$server_pid" 2>/dev/null; then break; fi
        sleep 1
      done
      if kill -0 -- "-$server_pid" 2>/dev/null; then
        kill -KILL -- "-$server_pid" 2>/dev/null || true
        status=1
      fi
    fi
    wait "$server_pid" 2>/dev/null || true
    if [[ -z "$(ss -H -ltn 'sport = :3200')" ]]; then
      mark 'OK: servidor administrativo encerrado.' || status=1
    else
      status=1
      echo 'Porta administrativa permaneceu ocupada.' >&2
    fi
  fi
  unset NTC_CMS_ADMIN_DATABASE_URL NTC_CMS_ADMIN_SECRET NTC_CMS_ADMIN_TEST_PASSWORD
  unset NTC_CMS_ADMIN_POC PGPASSWORD admin_password owner_password
  if [[ -n "$container" ]]; then
    if docker_cmd rm -fv "$container" >/dev/null; then
      mark 'OK: contêiner CMS e volume removidos.' || status=1
      if [[ "$local_mode" == 1 && -n "$(ss -H -ltn "sport = :$db_port")" ]]; then
        echo 'Porta PostgreSQL permaneceu ocupada.' >&2
        status=1
      fi
    else
      status=1
      echo 'Falha na remoção do contêiner CMS.' >&2
    fi
  fi
  if [[ "$status" == 0 ]]; then
    mark 'EA.6C: HTTP administrativo aprovada.' || status=1
  fi
  if [[ "$status" != 0 ]]; then mark 'EA.6C: HTTP administrativo reprovada.' || true; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

docker_cmd pull --platform linux/amd64 "$image"
container="$(POSTGRES_PASSWORD="$admin_password" docker_cmd create \
  --platform linux/amd64 \
  --network bridge \
  "${publish[@]}" \
  --security-opt no-new-privileges \
  --env POSTGRES_PASSWORD \
  --env POSTGRES_USER=postgres \
  --env POSTGRES_DB=postgres \
  --env 'POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256 --encoding=UTF8 --locale=C' \
  "$image" postgres \
  -c listen_addresses='*' \
  -c password_encryption=scram-sha-256 \
  -c log_statement=none \
  -c log_min_error_statement=panic)"
[[ "$container" =~ ^[a-f0-9]{64}$ ]]
[[ "$(docker_cmd inspect --format '{{.HostConfig.NetworkMode}}' "$container")" == bridge ]]
[[ "$(docker_cmd inspect --format '{{.HostConfig.Privileged}}' "$container")" == false ]]
[[ "$(docker_cmd inspect --format '{{len .HostConfig.PortBindings}}' "$container")" == 1 ]]
[[ "$(docker_cmd inspect --format '{{len .HostConfig.Binds}}' "$container")" == 0 ]]
[[ "$(docker_cmd inspect --format '{{range .Mounts}}{{.Type}}:{{.Destination}}{{end}}' "$container")" == 'volume:/var/lib/postgresql' ]]
docker_cmd start "$container" >/dev/null
[[ "$(docker_cmd port "$container" 5432/tcp)" == "127.0.0.1:$db_port" ]]
mark 'OK: publicação TCP restrita ao loopback do runner, sem bind mounts.'

psql_run() {
  local role="$1" db="$2"
  shift 2
  docker_cmd exec -i --env PGPASSWORD --env PGCONNECT_TIMEOUT=5 "$container" \
    psql -X -w -qAt -h 127.0.0.1 -p 5432 -U "$role" -d "$db" -v ON_ERROR_STOP=1 "$@"
}
ready=0
for _ in $(seq 1 60); do
  if [[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SELECT 1' 2>/dev/null)" == 1 ]]; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" == 1 ]]
[[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SHOW server_version_num')" == 180007 ]]
[[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SHOW server_encoding')" == UTF8 ]]
if ! {
  printf "CREATE ROLE ntc_cms_admin_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$owner_password"
  printf '%s\n' 'CREATE DATABASE ntc_cms_admin_poc OWNER ntc_cms_admin_poc;'
  printf '%s\n' 'REVOKE ALL ON DATABASE ntc_cms_admin_poc FROM PUBLIC;'
} | PGPASSWORD="$admin_password" psql_run postgres postgres >/dev/null 2>&1; then
  echo 'Falha ao provisionar banco CMS.' >&2
  exit 1
fi
owner_sql() {
  PGPASSWORD="$owner_password" psql_run "$database" "$database" "$@"
}
identity="$(owner_sql <<'SQL'
SELECT current_user = 'ntc_cms_admin_poc' AND session_user = current_user
  AND current_database() = 'ntc_cms_admin_poc'
  AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
  AND NOT rolreplication AND NOT rolbypassrls AND rolcanlogin
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid)
FROM pg_roles WHERE rolname = current_user;
SQL
)"
[[ "$identity" == t ]]
acl="$(PGPASSWORD="$admin_password" psql_run postgres "$database" <<'SQL'
SELECT datdba = 'ntc_cms_admin_poc'::regrole
  AND NOT EXISTS (
    SELECT 1 FROM aclexplode(COALESCE(datacl, acldefault('d', datdba))) WHERE grantee = 0
  )
FROM pg_database WHERE datname = current_database();
SQL
)"
[[ "$acl" == t ]]
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 0 ]]
mark 'OK: PostgreSQL 18.7, banco vazio, proprietário sem privilégios e PUBLIC revogado.'

export NTC_CMS_ADMIN_POC=1
export NTC_CMS_ADMIN_DATABASE_URL="postgresql://ntc_cms_admin_poc:$owner_password@127.0.0.1:$db_port/ntc_cms_admin_poc"
export NTC_CMS_ADMIN_SECRET="$(openssl rand -hex 32)"
export NTC_CMS_ADMIN_TEST_PASSWORD="$(openssl rand -hex 32)"
[[ "$NTC_CMS_ADMIN_SECRET" =~ ^[a-f0-9]{64}$ && "$NTC_CMS_ADMIN_TEST_PASSWORD" =~ ^[a-f0-9]{64}$ ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_ADMIN_DATABASE_URL"; fi
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_ADMIN_SECRET"; fi
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_ADMIN_TEST_PASSWORD"; fi
export PAYLOAD_DISABLE_DEPENDENCY_CHECKER=true
export NEXT_TELEMETRY_DISABLED=1
cd "$target"

NODE_ENV=production timeout 90s node payload-cli.mjs migrate
NODE_ENV=production timeout 90s node payload-cli.mjs migrate:status
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 9 ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: migration administrativa original e histórico confirmados.'
NODE_ENV=production timeout 90s node payload-cli.mjs generate:importmap
NODE_ENV=production timeout 90s node payload-cli.mjs generate:types
NODE_ENV=production timeout 90s node ci-seed.mjs
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(email = 'cms-ci@example.invalid') FROM users")" == t ]]
mark 'OK: conta sintética exclusiva confirmada por SQL.'

# O processo de grupo próprio permite encerrar o wrapper e os descendentes.
unset NODE_ENV
setsid node start-admin.mjs &
server_pid=$!
ready=0
for _ in $(seq 1 60); do
  kill -0 "$server_pid" 2>/dev/null || { echo 'Servidor terminou antes de iniciar.' >&2; exit 1; }
  if curl --noproxy '*' --silent --max-time 1 --output /dev/null http://127.0.0.1:3200/; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" == 1 ]]
[[ "$(ss -H -ltn 'sport = :3200' | awk '{print $4}')" == '127.0.0.1:3200' ]]
mark 'OK: servidor Next.js vinculado somente a 127.0.0.1:3200.'

# A compilação inicial pode ocorrer na primeira requisição; manter timeout HTTP original.
timeout 300s node --test http-smoke.mjs
mark 'OK: 13 testes HTTP originais aprovados.'
timeout 300s node ci-auth-smoke.mjs
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM foundation_probes) = 0 AND (SELECT count(*) FROM users) = 1 AND (SELECT count(*) FROM users_sessions) = 0')" == t ]]
mark 'OK: autenticação HTTP, logout e estado SQL final confirmados.'
