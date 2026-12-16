#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077

# O marcador de integração é emitido exclusivamente por este script.
[[ -z "${NTC_CMS_INTEGRATED_FIXTURE:-}" ]] || {
  echo 'Marcador de fixture integrada não pode ser herdado.' >&2
  exit 64
}

local_mode=0
if [[ "$#" == 1 && "$1" == --local-docker-poc ]]; then
  if [[ "${NTC_CMS_PERSISTENCE_LOCAL:-}" != 1 || -n "${CI:-}${GITHUB_ACTIONS:-}${RUNNER_ENVIRONMENT:-}${RUNNER_OS:-}${GITHUB_SHA:-}${GITHUB_RUN_ID:-}${GITHUB_RUN_ATTEMPT:-}${RUNNER_TEMP:-}${NTC_CMS_PERSISTENCE_CI:-}${NTC_CMS_NATIVE_NEXT_CI:-}${NTC_CMS_NATIVE_NEXT_LOCAL:-}${NTC_CMS_MODEL_CI:-}${NTC_CMS_MODEL_LOCAL:-}${VERCEL:-}" ||
        "$(uname -s)" != Linux || "$(id -u)" == 0 ]]; then
    echo 'Ambiente CMS local não autorizado.' >&2
    exit 64
  fi
  local_mode=1
else
  if [[ "${CI:-}" != true || "${GITHUB_ACTIONS:-}" != true ||
        "${RUNNER_ENVIRONMENT:-}" != github-hosted || "${RUNNER_OS:-}" != Linux ||
        "${NTC_CMS_PERSISTENCE_CI:-}" != 1 || -n "${VERCEL:-}${NTC_CMS_PERSISTENCE_LOCAL:-}${NTC_CMS_NATIVE_NEXT_LOCAL:-}${NTC_CMS_MODEL_LOCAL:-}" || "$#" != 0 ]]; then
    echo 'Ambiente CMS CI não autorizado.' >&2
    exit 64
  fi
fi

# A avaliação interativa não pode ser ativada no CI hospedado.
if [[ -n "${NTC_CMS_NAVIGATION_REVIEW:-}" ]]; then
  [[ "$local_mode" == 1 && "$NTC_CMS_NAVIGATION_REVIEW" == 1 && -t 0 && -n "${DISPLAY:-}" ]] || {
    echo 'Avaliação visual disponível somente no Docker local com terminal e display.' >&2
    exit 64
  }
fi

unset DOCKER_HOST DOCKER_CONTEXT
# Nunca herdar parâmetros libpq de uma instalação do mantenedor.
for name in $(compgen -e); do
  if [[ "$name" =~ ^PG ]]; then unset "$name"; fi
done
root="$(cd -- "$(dirname -- "$0")/../.." && pwd -P)"
target="$root/.local/cms-foundation"
[[ -f "$target/payload.config.js" && -f "$target/ci-persistence.mjs" && -d "$target/node_modules" ]]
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
  db_port=15433
  publish=(--publish 127.0.0.1:15433:5432)
  sha="$(git -C "$root" rev-parse HEAD)"
  [[ "$sha" =~ ^[a-f0-9]{40}$ ]]
  evidence_root="$HOME/ntc-quality-evidence/$sha"
  mkdir -p "$evidence_root"
  evidence="$(mktemp -d "$evidence_root/cms-persistence-local.XXXXXXXX")"
  report="$evidence/ntc-cms-persistence-local.txt"
  printf 'CMS Foundation persistence LOCAL (not hosted CI)\nsha=%s\nmode=local-docker\n' "$sha" > "$report"
  echo "Evidências locais (não CI): $evidence"
  [[ ! -e "$target/native-next/.env" && ! -e "$target/native-next/.env.local" && ! -e "$target/native-next/.env.development" && ! -e "$target/native-next/.env.development.local" ]]
else
  [[ "${GITHUB_SHA:-}" =~ ^[a-f0-9]{40}$ && "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]
  report="${RUNNER_TEMP:?}/ntc-cms-persistence.txt"
  printf 'CMS Foundation persistence\nsha=%s\nrun=%s\nattempt=%s\n' "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$report"
fi
[[ -z "$(ss -H -ltn "sport = :$db_port")" ]] || { echo 'Porta experimental ocupada.' >&2; exit 1; }
[[ -z "$(ss -H -ltn 'sport = :3201')" ]] || { echo 'Porta Next nativa ocupada.' >&2; exit 1; }
mark() {
  printf '%s\n' "$1" >> "$report"
  printf '%s\n' "$1"
}

image='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
database='ntc_cms_poc'
container=''
native_next_pid=''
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
  if [[ -n "$native_next_pid" ]]; then
    if kill -0 -- "-$native_next_pid" 2>/dev/null; then
      kill -TERM -- "-$native_next_pid" 2>/dev/null || true
      for _ in $(seq 1 20); do
        if ! kill -0 -- "-$native_next_pid" 2>/dev/null; then break; fi
        sleep 1
      done
      if kill -0 -- "-$native_next_pid" 2>/dev/null; then
        kill -KILL -- "-$native_next_pid" 2>/dev/null || true
        status=1
      fi
    fi
    wait "$native_next_pid" 2>/dev/null || true
    if [[ -z "$(ss -H -ltn 'sport = :3201')" ]]; then
      mark 'OK: servidor Next nativo encerrado.' || status=1
    else
      echo 'Porta Next nativa permaneceu ocupada.' >&2
      status=1
    fi
  fi
  unset NTC_CMS_INTEGRATED_FIXTURE NTC_CMS_NATIVE_NEXT_CI NTC_CMS_NATIVE_NEXT_LOCAL NTC_CMS_NATIVE_NEXT_SECRET NTC_CMS_NATIVE_MFA_KEY NTC_CMS_NATIVE_MFA_SCOPE NTC_CMS_NATIVE_ADMISSION_KEY
  unset NTC_CMS_POC_DATABASE_URL NTC_CMS_PERSISTENCE_LABEL NTC_CMS_POC PGPASSWORD admin_password owner_password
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
    mark 'EA.6B: persistência CMS aprovada.' || status=1
  fi
  if [[ "$status" != 0 ]]; then mark 'EA.6B: persistência CMS reprovada.' || true; fi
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
  printf "CREATE ROLE ntc_cms_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$owner_password"
  printf '%s\n' 'CREATE DATABASE ntc_cms_poc OWNER ntc_cms_poc;'
  printf '%s\n' 'REVOKE ALL ON DATABASE ntc_cms_poc FROM PUBLIC;'
} | PGPASSWORD="$admin_password" psql_run postgres postgres >/dev/null 2>&1; then
  echo 'Falha ao provisionar banco CMS.' >&2
  exit 1
fi
owner_sql() {
  PGPASSWORD="$owner_password" psql_run "$database" "$database" "$@"
}
admin_sql() {
  PGPASSWORD="$admin_password" psql_run postgres "$database" "$@"
}
identity="$(owner_sql <<'SQL'
SELECT current_user = 'ntc_cms_poc' AND session_user = current_user
  AND current_database() = 'ntc_cms_poc'
  AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
  AND NOT rolreplication AND NOT rolbypassrls AND rolcanlogin
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid)
FROM pg_roles WHERE rolname = current_user;
SQL
)"
[[ "$identity" == t ]]
acl="$(PGPASSWORD="$admin_password" psql_run postgres "$database" <<'SQL'
SELECT datdba = 'ntc_cms_poc'::regrole
  AND NOT EXISTS (
    SELECT 1 FROM aclexplode(COALESCE(datacl, acldefault('d', datdba))) WHERE grantee = 0
  )
FROM pg_database WHERE datname = current_database();
SQL
)"
[[ "$acl" == t ]]
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 0 ]]
mark 'OK: PostgreSQL 18.7, banco vazio, proprietário sem privilégios e PUBLIC revogado.'

export NTC_CMS_POC=1
export NTC_CMS_POC_DATABASE_URL="postgresql://ntc_cms_poc:$owner_password@127.0.0.1:$db_port/ntc_cms_poc"
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_POC_DATABASE_URL"; fi
if [[ "$local_mode" == 1 ]]; then
  export NTC_CMS_PERSISTENCE_LABEL="local-$(openssl rand -hex 16)"
  [[ "$NTC_CMS_PERSISTENCE_LABEL" =~ ^local-[a-f0-9]{32}$ ]]
else
  export NTC_CMS_PERSISTENCE_LABEL="ci-$(openssl rand -hex 16)"
  [[ "$NTC_CMS_PERSISTENCE_LABEL" =~ ^ci-[a-f0-9]{32}$ ]]
fi
export PAYLOAD_DISABLE_DEPENDENCY_CHECKER=true
export NODE_ENV=production
export NEXT_TELEMETRY_DISABLED=1
cd "$target"

verify_schema() {
  [[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 9 ]]
  [[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
}

timeout 90s npm run migrate
verify_schema
timeout 90s npm run migrate
timeout 90s npm run migrate:status
verify_schema
mark 'OK: migration Payload aplicada uma vez; reaplicação não duplicou histórico; nove tabelas.'

# Smoke original, sem ler .env local; dois processos distintos.
timeout 90s node smoke.mjs
timeout 90s node smoke.mjs
[[ "$(owner_sql -c 'SELECT count(*) FROM foundation_probes')" == 0 ]]
mark 'OK: dois smoke tests originais aprovados e sem registros residuais.'

timeout 90s node ci-persistence.mjs create
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(label = '$NTC_CMS_PERSISTENCE_LABEL') FROM foundation_probes")" == t ]]
mark 'OK: criação autorizada persistida e criação não autorizada recusada.'
timeout 90s node ci-persistence.mjs update
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(label = '$NTC_CMS_PERSISTENCE_LABEL-updated') FROM foundation_probes")" == t ]]
mark 'OK: segunda conexão leu e atualizou; leitura, atualização e exclusão não autorizadas recusadas.'
timeout 90s node ci-persistence.mjs delete
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM foundation_probes) = 0 AND (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0')" == t ]]
verify_schema
mark 'OK: terceira conexão leu atualização, excluiu registro e preservou histórico; zero contas e sessões.'

# 03B.2A: apenas depois de todas as verificações históricas, no mesmo contêiner efêmero.
# A extensão não entra no histórico de migrations nem é copiada para o painel 02B.
owner_sql < native-identity-ci.sql >/dev/null
timeout 90s node native-auth-ci.mjs
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(email = 'native-ci@example.invalid' AND role = 'administrator' AND status = 'active' AND _verified IS TRUE AND _verificationtoken IS NULL) FROM users")" == t ]]
[[ "$(owner_sql -c 'SELECT count(*) FROM users_sessions')" == 0 ]]
[[ "$(owner_sql -c 'SELECT count(*) FROM foundation_probes')" == 0 ]]
verify_schema
mark 'OK: 03B.2A, identidade nativa, verificação de e-mail, login e logout; zero sessões residuais.'

# 03B.2B: executar após a prova 03B.2A, sem alterar suas verificações.
owner_sql < native-bootstrap-ci.sql >/dev/null
timeout 90s node native-bootstrap-ci.mjs
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: 03B.2B, bootstrap transacional de uso único, rollback e 50 chamadas concorrentes.'

# 03B.2C.1: HTTP nativo isolado, depois de validar integralmente o bootstrap.
owner_sql < native-totp-ci.sql >/dev/null
owner_sql < native-mfa-ci.sql >/dev/null
admin_sql < native-security-ci.sql >/dev/null
timeout 90s node native-http-ci.mjs
# Conferir trilha por conexão administrativa; nunca publicar registros ou IDs.
[[ "$(admin_sql -c "SELECT count(DISTINCT action) FROM ntc_security.events WHERE outcome = 'accepted' AND action IN ('login','logout','enroll','activate','verify','recover','regenerate','authorize','revoke-others','account.role','account.status','limit.origin','limit.account')")" == 13 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'recover' AND outcome = 'accepted'")" == 2 ]]
[[ "$(admin_sql -c "SELECT EXISTS (SELECT 1 FROM ntc_security.events WHERE action = 'http.error' AND outcome = 'error') AND EXISTS (SELECT 1 FROM ntc_security.events WHERE outcome = 'denied')")" == t ]]
[[ "$(admin_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.events','SELECT,UPDATE,DELETE,TRUNCATE') AND has_column_privilege('ntc_cms_poc','ntc_security.events','action','INSERT')")" == t ]]
admin_sql -c 'DROP SCHEMA ntc_security CASCADE' >/dev/null 2>&1
mark 'OK: auditoria transacional, privilégios restritos, inatividade e admissão persistida.'
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM ntc_native_recovery) = 0 AND (SELECT count(*) FROM ntc_native_totp) = 0')" == t ]]
owner_sql -c 'DROP TABLE public.ntc_native_recovery; DROP TABLE public.ntc_native_totp; ALTER TABLE public.users_sessions DROP COLUMN mfa_factor, DROP COLUMN mfa_seen' >/dev/null
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users_sessions' AND column_name IN ('mfa_factor','mfa_seen')")" == 0 ]]
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
mark 'OK: 03B.2C.1, HTTP nativo restrito, login, logout e zero sessões residuais.'

# 03B.3A: sem servidor HTTP ativo; provar alteração e revogação na identidade fechada.
timeout 90s node native-account-ci.mjs
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: 03B.3A, mudança de conta, revogação, rollback e último administrador.'

# 03B.3B.1: sessões Local API cooperantes; não expor fixtures no servidor HTTP.
timeout 90s node native-session-ci.mjs
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: 03B.3B.1, login e logout serializados, suspensão e expiração persistida.'

# 03C.1: comparar alternativas de vínculo MFA sem conceder assurance.
owner_sql < native-mfa-binding-ci.sql >/dev/null
timeout 90s node native-mfa-binding-ci.mjs
[[ "$(owner_sql -c 'SELECT count(*) FROM ntc_mfa_binding_probe')" == 0 ]]
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
owner_sql -c 'DROP TABLE public.ntc_mfa_binding_probe; ALTER TABLE public.users_sessions DROP COLUMN binding_probe' >/dev/null
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users_sessions' AND column_name = 'binding_probe'")" == 0 ]]
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: 03C.1, comparação de vínculo MFA sem elevação de assurance; fixture descartada.'

# 03C: fator TOTP experimental, inscrição e consumo de passo; sem elevar assurance.
owner_sql < native-totp-ci.sql >/dev/null
timeout 90s node native-totp-ci.mjs
[[ "$(owner_sql -c 'SELECT count(*) FROM ntc_native_totp')" == 0 ]]
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
owner_sql -c 'DROP TABLE public.ntc_native_totp' >/dev/null
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: 03C, fator TOTP e consumo concorrente; fixture descartada, assurance password.'

# 03D: backup de banco sintético sem servidor HTTP ativo; restaurar em outro banco.
owner_sql < native-totp-ci.sql >/dev/null
owner_sql < native-mfa-ci.sql >/dev/null
admin_sql < native-security-ci.sql >/dev/null
timeout 90s node native-backup-ci.mjs
[[ "$(admin_sql -c "SELECT (SELECT count(*) FROM users) = 1 AND (SELECT count(*) FROM users_sessions WHERE mfa_factor IS NOT NULL) = 1 AND (SELECT count(*) FROM ntc_native_totp) = 1 AND (SELECT count(*) FROM ntc_native_recovery) = 8 AND (SELECT count(*) FROM foundation_probes) = 1")" == t ]]
source_digest="$(admin_sql < native-backup-fingerprint.sql)"
[[ "$source_digest" =~ ^[a-f0-9]{64}$ ]]
backup_start="$(date +%s)"
PGPASSWORD="$admin_password" docker_cmd exec --env PGPASSWORD "$container" \
  sh -c 'umask 077; exec pg_dump "$@"' sh \
  -h 127.0.0.1 -U postgres -d "$database" -Fc -f /tmp/ntc-cms-synthetic.dump >/dev/null 2>&1
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'CREATE DATABASE ntc_cms_restore_poc OWNER ntc_cms_poc' >/dev/null
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'REVOKE ALL ON DATABASE ntc_cms_restore_poc FROM PUBLIC' >/dev/null
restore_start="$(date +%s)"
PGPASSWORD="$admin_password" docker_cmd exec --env PGPASSWORD "$container" pg_restore \
  -h 127.0.0.1 -U postgres -d ntc_cms_restore_poc --exit-on-error \
  /tmp/ntc-cms-synthetic.dump >/dev/null 2>&1
restore_sql() {
  PGPASSWORD="$admin_password" psql_run postgres ntc_cms_restore_poc "$@"
}
[[ "$(restore_sql < native-backup-fingerprint.sql)" == "$source_digest" ]]
[[ "$(restore_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.events','SELECT,UPDATE,DELETE,TRUNCATE')")" == t ]]
restore_sql < native-backup-quarantine.sql >/dev/null
[[ "$(restore_sql -c "SELECT (SELECT count(*) FROM users WHERE status = 'suspended' AND NOT _verified AND hash IS NULL AND salt IS NULL AND reset_password_token IS NULL AND _verificationtoken IS NULL) = 1 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM ntc_native_totp) = 0 AND (SELECT count(*) FROM ntc_native_recovery) = 0 AND (SELECT count(*) FROM foundation_probes WHERE label = 'synthetic-backup-ci') = 1")" == t ]]
[[ "$(admin_sql < native-backup-fingerprint.sql)" == "$source_digest" ]]
restore_end="$(date +%s)"
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'DROP DATABASE ntc_cms_restore_poc' >/dev/null
docker_cmd exec "$container" rm -f /tmp/ntc-cms-synthetic.dump
unset source_digest
owner_sql -c 'DELETE FROM public.users; DELETE FROM public.foundation_probes' >/dev/null
admin_sql -c 'DROP SCHEMA ntc_security CASCADE' >/dev/null 2>&1
owner_sql -c 'DROP TABLE public.ntc_native_recovery; DROP TABLE public.ntc_native_totp; ALTER TABLE public.users_sessions DROP COLUMN mfa_factor, DROP COLUMN mfa_seen' >/dev/null
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
mark "OK: backup e restauração sintéticos, integridade conferida, credenciais em quarentena; total=$((restore_end - backup_start))s, restauração=$((restore_end - restore_start))s."

# 04: modelo candidato em banco novo, push nativo somente nesta prova.
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'CREATE DATABASE ntc_cms_model_poc OWNER ntc_cms_poc' >/dev/null
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'REVOKE ALL ON DATABASE ntc_cms_model_poc FROM PUBLIC' >/dev/null
model_sql() {
  PGPASSWORD="$owner_password" psql_run ntc_cms_poc ntc_cms_model_poc "$@"
}
[[ "$(model_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 0 ]]
if [[ "$local_mode" == 1 ]]; then
  NTC_CMS_MODEL_LOCAL=1 NODE_ENV=development timeout 90s node content-model-ci.mjs
else
  NTC_CMS_MODEL_CI=1 NODE_ENV=development timeout 90s node content-model-ci.mjs
fi
# pushDevSchema pode sair com código zero se não aplicar o schema: exigir evidência física.
[[ "$(model_sql -c "SELECT (SELECT count(*) FROM entries) = 2 AND (SELECT count(*) FROM laboratories) = 1 AND (SELECT count(*) FROM equipment) = 1 AND (SELECT count(*) FROM users) = 1 AND (SELECT count(*) FROM media) = 0")" == t ]]
[[ "$(model_sql -c "SELECT count(*) = 1 AND bool_and(name = 'dev' AND batch = -1) FROM payload_migrations")" == t ]]
[[ "$(model_sql -c "SELECT title FROM entries WHERE slug = 'fixture-page'")" == 'Página sintética' ]]
# 06: reabrir o modelo já persistido somente para leitura, sem habilitar o painel.
if [[ "$local_mode" == 1 ]]; then
  NTC_CMS_MODEL_LOCAL=1 NODE_ENV=development timeout 90s node admin-content-ci.mjs
else
  NTC_CMS_MODEL_CI=1 NODE_ENV=development timeout 90s node admin-content-ci.mjs
fi
[[ "$(model_sql -c "SELECT (SELECT count(*) FROM entries) = 2 AND (SELECT count(*) FROM users) = 1 AND (SELECT count(*) FROM payload_migrations) = 1")" == t ]]
[[ "$(model_sql -c "SELECT title FROM entries WHERE slug = 'fixture-page'")" == 'Página sintética' ]]
mark 'OK: fase 06, composição administrativa fechada e releitura sintética sem escrita.'
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'DROP DATABASE ntc_cms_model_poc' >/dev/null
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
mark 'OK: fase 04, modelagem nativa em banco separado; sem alterar migration histórica.'

# 06: o banco histórico permanece intacto após as provas anteriores.
# Criar outro banco vazio com o nome fixo exigido pela autoridade de identidade.
[[ -z "${NTC_CMS_INTEGRATED_FIXTURE:-}" ]]
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'ALTER DATABASE ntc_cms_poc RENAME TO ntc_cms_history_poc' >/dev/null
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'CREATE DATABASE ntc_cms_poc OWNER ntc_cms_poc' >/dev/null
PGPASSWORD="$admin_password" psql_run postgres postgres \
  -c 'REVOKE ALL ON DATABASE ntc_cms_poc FROM PUBLIC' >/dev/null
history_sql() {
  PGPASSWORD="$owner_password" psql_run ntc_cms_poc ntc_cms_history_poc "$@"
}
export NTC_CMS_INTEGRATED_FIXTURE=1
NODE_ENV=development timeout 90s node native-next/native-content-setup-ci.mjs schema
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = 'dev' AND batch = -1) FROM payload_migrations")" == t ]]
owner_sql < native-bootstrap-ci.sql >/dev/null
NODE_ENV=development timeout 90s node native-next/native-content-setup-ci.mjs bootstrap
integrated_tables="$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
[[ "$integrated_tables" =~ ^[0-9]+$ && "$integrated_tables" -gt 10 ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(consumed) FROM ntc_identity_bootstrap")" == t ]]
mark 'OK: banco integrado descartável criado; banco histórico preservado separadamente.'

# 03B.2C.2 / 03C: mesmas provas Next no banco integrado, sem alterar o histórico.
owner_sql < native-totp-ci.sql >/dev/null
owner_sql < native-mfa-ci.sql >/dev/null
admin_sql < native-security-ci.sql >/dev/null
admin_sql < native-next/native-drafts-ci.sql >/dev/null
[[ -z "$(ss -H -ltn 'sport = :3201')" ]] || { echo 'Porta Next nativa ocupada.' >&2; exit 1; }
if [[ "$local_mode" == 1 ]]; then
  export NTC_CMS_NATIVE_NEXT_LOCAL=1
else
  export NTC_CMS_NATIVE_NEXT_CI=1
fi
export NTC_CMS_NATIVE_NEXT_SECRET="$(openssl rand -hex 32)"
[[ "$NTC_CMS_NATIVE_NEXT_SECRET" =~ ^[a-f0-9]{64}$ ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_NATIVE_NEXT_SECRET"; fi
export NTC_CMS_NATIVE_MFA_KEY="$(openssl rand -hex 32)"
export NTC_CMS_NATIVE_MFA_SCOPE="$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"
[[ "$NTC_CMS_NATIVE_MFA_KEY" =~ ^[a-f0-9]{64}$ && "$NTC_CMS_NATIVE_MFA_KEY" != "$NTC_CMS_NATIVE_NEXT_SECRET" ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_NATIVE_MFA_KEY"; fi
export NTC_CMS_NATIVE_ADMISSION_KEY="$(openssl rand -hex 32)"
[[ "$NTC_CMS_NATIVE_ADMISSION_KEY" =~ ^[a-f0-9]{64}$ && "$NTC_CMS_NATIVE_ADMISSION_KEY" != "$NTC_CMS_NATIVE_MFA_KEY" && "$NTC_CMS_NATIVE_ADMISSION_KEY" != "$NTC_CMS_NATIVE_NEXT_SECRET" ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$NTC_CMS_NATIVE_ADMISSION_KEY"; fi
[[ -f tsconfig.json && -f native-next/next.config.mjs && -f native-next/tsconfig.json ]]
# Dependências TypeScript fixadas: não deixar Next instalar pacotes implicitamente.
node --input-type=module -e 'import { createRequire } from "node:module"; import assert from "node:assert/strict"; const require = createRequire(process.cwd() + "/package.json"); const { devDependencies } = require("./package.json"); for (const name of ["typescript", "@types/react", "@types/react-dom"]) { const location = require.resolve(name + "/package.json"); assert.ok(location.startsWith(process.cwd() + "/node_modules/")); assert.equal(require(location).version, devDependencies[name]); }'
node node_modules/typescript/bin/tsc --project native-next/tsconfig.json
setsid env NODE_ENV=development node node_modules/next/dist/bin/next dev native-next --hostname 127.0.0.1 --port 3201 &
native_next_pid=$!
ready=0
for _ in $(seq 1 60); do
  kill -0 "$native_next_pid" 2>/dev/null || { echo 'Next terminou antes de iniciar.' >&2; exit 1; }
  if [[ "$(ss -H -ltn 'sport = :3201' | awk '{print $4}')" == '127.0.0.1:3201' ]]; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" == 1 ]]
mark 'OK: Next nativo vinculado somente a 127.0.0.1:3201.'
if [[ "${NTC_CMS_NAVIGATION_REVIEW:-}" == 1 ]]; then
  timeout 900s node native-next/native-next-ci.mjs
else
  timeout 300s node native-next/native-next-ci.mjs
fi
# Conferir trilha por conexão administrativa; nunca publicar registros ou IDs.
[[ "$(admin_sql -c "SELECT count(DISTINCT action) FROM ntc_security.events WHERE outcome = 'accepted' AND action IN ('login','logout','enroll','activate','verify','recover','regenerate','authorize','revoke-others','account.role','account.status','limit.origin','limit.account')")" == 13 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'recover' AND outcome = 'accepted'")" == 2 ]]
[[ "$(admin_sql -c "SELECT EXISTS (SELECT 1 FROM ntc_security.events WHERE action = 'http.error' AND outcome = 'error') AND EXISTS (SELECT 1 FROM ntc_security.events WHERE outcome = 'denied')")" == t ]]
[[ "$(admin_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.events','SELECT,UPDATE,DELETE,TRUNCATE') AND has_column_privilege('ntc_cms_poc','ntc_security.events','action','INSERT')")" == t ]]
# Conferir escrita editorial apenas após as provas do banco integrado.
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'draft.create' AND outcome = 'accepted'")" -ge 1 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'draft.update' AND outcome = 'accepted'")" -ge 1 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'draft.restore' AND outcome = 'accepted'")" == 2 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'draft.submit' AND outcome = 'accepted'")" == 14 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'review.approve' AND outcome = 'accepted'")" == 10 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'review.reject' AND outcome = 'accepted'")" == 2 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'draft.repair' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 6 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'review.return' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 3 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'content.publish' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 4 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'content.unpublish' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 3 ]]
[[ "$(admin_sql -c 'SELECT count(*) FROM ntc_security.draft_heads')" == 0 ]]
[[ "$(admin_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.draft_heads','DELETE,TRUNCATE')")" == t ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action IN ('draft.create','draft.update','draft.restore','draft.submit','review.approve','review.reject') AND outcome = 'accepted' AND (actor_id IS NULL OR target_id IS NULL)")" == 0 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'media.ingest' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 6 ]]
[[ "$(admin_sql -c 'SELECT count(*) FROM ntc_security.media_blobs')" == 0 ]]
[[ "$(admin_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.media_blobs','UPDATE,DELETE,TRUNCATE')")" == t ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'media.authorize' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 2 ]]
[[ "$(admin_sql -c "SELECT count(*) FROM ntc_security.events WHERE action = 'media.revoke' AND outcome = 'accepted' AND actor_id IS NOT NULL AND target_id IS NOT NULL")" == 3 ]]
[[ "$(admin_sql -c 'SELECT count(*) FROM ntc_security.media_rights_decisions')" == 0 ]]
[[ "$(admin_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.media_rights_decisions','UPDATE,DELETE,TRUNCATE')")" == t ]]
mark 'OK: decisões de direitos auditadas e histórico sintético descartado.'
mark 'OK: ingestão privada auditada; binários descartados por FK.'
[[ "$(admin_sql -c 'SELECT count(*) FROM ntc_security.publication_receipts')" == 4 ]]
[[ "$(admin_sql -c 'SELECT count(*) FROM ntc_security.publication_withdrawals')" == 3 ]]
[[ "$(admin_sql -c "SELECT NOT has_table_privilege('ntc_cms_poc','ntc_security.publication_receipts','UPDATE,DELETE,TRUNCATE') AND NOT has_table_privilege('ntc_cms_poc','ntc_security.publication_withdrawals','UPDATE,DELETE,TRUNCATE')")" == t ]]
[[ "$(admin_sql -c "SELECT count(*) = 1 AND bool_and(tgdeferrable AND tginitdeferred AND tgenabled = 'O') FROM pg_trigger WHERE tgrelid = 'public._entries_v'::regclass AND tgname = 'ntc_protected_version_delete'")" == t ]]
mark 'OK: barreira diferida de retenção permanece ativa após as provas.'
mark 'OK: recibos por ciclo sobrevivem à limpeza dos documentos sintéticos.'
mark 'OK: auditoria editorial persistida e marcadores de rascunho descartados.'
admin_sql -c 'DROP SCHEMA ntc_security CASCADE' >/dev/null 2>&1
mark 'OK: auditoria transacional, privilégios restritos, inatividade e admissão persistida.'
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM ntc_native_recovery) = 0 AND (SELECT count(*) FROM ntc_native_totp) = 0')" == t ]]
owner_sql -c 'DROP TABLE public.ntc_native_recovery; DROP TABLE public.ntc_native_totp; ALTER TABLE public.users_sessions DROP COLUMN mfa_factor, DROP COLUMN mfa_seen' >/dev/null
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == "$integrated_tables" ]]
[[ "$(owner_sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users_sessions' AND column_name IN ('mfa_factor','mfa_seen')")" == 0 ]]
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
[[ "$(owner_sql -c 'SELECT count(*) = 1 AND bool_and(consumed AND administrator_id IS NOT NULL) FROM ntc_identity_bootstrap')" == t ]]
[[ "$(owner_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == "$integrated_tables" ]]
[[ "$(owner_sql -c "SELECT count(*) = 1 AND bool_and(name = 'dev' AND batch = -1) FROM payload_migrations")" == t ]]
[[ "$(owner_sql -c 'SELECT (SELECT count(*) FROM entries) = 0 AND (SELECT count(*) FROM categories) = 0 AND (SELECT count(*) FROM media) = 0 AND (SELECT count(*) FROM import_provenance) = 0')" == t ]]
[[ "$(history_sql -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" == 10 ]]
[[ "$(history_sql -c "SELECT count(*) = 1 AND bool_and(name = '20261203_215050_foundation' AND batch = 1) FROM payload_migrations")" == t ]]
[[ "$(history_sql -c 'SELECT (SELECT count(*) FROM users) = 0 AND (SELECT count(*) FROM users_sessions) = 0 AND (SELECT count(*) FROM foundation_probes) = 0')" == t ]]
mark 'OK: banco histórico preservou migration, schema e ausência de registros.'
mark 'OK: 03B.2C.2, autenticação nativa via Next e superfície administrativa fechada.'
mark 'OK: 03C, MFA e recovery em HTTP e Next, SID rotacionado, RBAC e fixtures descartadas.'
mark 'OK: 03D, controles operacionais e restauração sintética; nenhuma liberação de produção.'
