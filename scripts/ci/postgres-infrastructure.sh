#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077

# CI hospedado ou modo local explicitamente autorizado; nunca Docker remoto.
local_mode=0
if [[ "$#" == 1 && "$1" == --local-docker-poc &&
      "${NTC_POSTGRES_LOCAL:-}" == 1 && -z "${CI:-}" &&
      -z "${GITHUB_ACTIONS:-}" && -z "${RUNNER_ENVIRONMENT:-}" &&
      -z "${RUNNER_OS:-}" && -z "${NTC_POSTGRES_CI:-}" && -z "${VERCEL:-}" &&
      "$(uname -s)" == Linux && "$EUID" != 0 ]]; then
  local_mode=1
elif [[ "${CI:-}" != true || "${GITHUB_ACTIONS:-}" != true ||
        "${RUNNER_ENVIRONMENT:-}" != github-hosted || "${RUNNER_OS:-}" != Linux ||
        "${NTC_POSTGRES_CI:-}" != 1 || "$#" != 0 || -n "${NTC_POSTGRES_LOCAL:-}" ]]; then
  echo 'Ambiente PostgreSQL não autorizado.' >&2
  exit 64
fi

if [[ "$local_mode" == 1 ]]; then
  [[ -S /var/run/docker.sock && -w /var/run/docker.sock ]] || {
    echo 'Socket Docker local indisponível.' >&2; exit 64;
  }
  root="$(cd -- "$(dirname -- "$0")/../.." && pwd -P)"
  [[ "$root" != /mnt/* && "$(pwd -P)" == "$root" ]]
  [[ -z "$(git status --porcelain)" ]] || { echo 'Árvore de trabalho não limpa.' >&2; exit 64; }
  sha="$(git rev-parse HEAD)"
  [[ "$sha" =~ ^[a-f0-9]{40}$ ]]
  evidence_base="$HOME/ntc-quality-evidence/$sha"
  mkdir -p -- "$evidence_base"
  evidence="$(mktemp -d "$evidence_base/postgres-local.XXXXXXXX")"
  printf 'mode=local-docker\nsha=%s\n' "$sha" > "$evidence/environment.txt"
  journal="$evidence/ntc-postgres-journal.txt"
  printf 'Evidências locais (não CI): %s\n' "$evidence"
else
  journal="${RUNNER_TEMP:?}/ntc-postgres-journal.txt"
fi
: > "$journal"
mark() {
  printf '%s\n' "$1" >> "$journal"
}

unset DOCKER_HOST DOCKER_CONTEXT
image='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
database='ntc_cms_identity_poc'
container=''
admin_password="$(openssl rand -hex 32)"
owner_password="$(openssl rand -hex 32)"
[[ "$admin_password" =~ ^[a-f0-9]{64}$ && "$owner_password" =~ ^[a-f0-9]{64}$ ]]
[[ "$admin_password" != "$owner_password" ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$admin_password"; fi
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$owner_password"; fi

docker_cmd() {
  docker --host unix:///var/run/docker.sock "$@"
}

cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$container" ]]; then
    if docker_cmd rm -fv "$container" >/dev/null; then
      echo 'OK: contêiner e volumes anônimos removidos.'
      if ! mark cleanup; then status=1; fi
    else
      echo 'Falha na remoção do contêiner de teste.' >&2
      status=1
    fi
  fi
  unset admin_password owner_password authority_password fence_password recovery_password usage_password PGPASSWORD
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

docker_cmd pull --platform linux/amd64 "$image"
container="$(POSTGRES_PASSWORD="$admin_password" docker_cmd create \
  --platform linux/amd64 \
  --network none \
  --security-opt no-new-privileges \
  --env POSTGRES_PASSWORD \
  --env POSTGRES_USER=postgres \
  --env POSTGRES_DB=postgres \
  --env 'POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=scram-sha-256 --encoding=UTF8 --locale=C' \
  "$image" postgres \
  -c listen_addresses=127.0.0.1 \
  -c password_encryption=scram-sha-256 \
  -c log_statement=none \
  -c log_min_error_statement=panic)"
[[ "$container" =~ ^[a-f0-9]{64}$ ]]
[[ "$(docker_cmd inspect --format '{{.HostConfig.NetworkMode}}' "$container")" == none ]]
[[ "$(docker_cmd inspect --format '{{.HostConfig.Privileged}}' "$container")" == false ]]
[[ "$(docker_cmd inspect --format '{{len .HostConfig.PortBindings}}' "$container")" == 0 ]]
[[ "$(docker_cmd inspect --format '{{len .HostConfig.Binds}}' "$container")" == 0 ]]
[[ "$(docker_cmd inspect --format '{{range .Mounts}}{{.Type}}:{{.Destination}}{{end}}' "$container")" == 'volume:/var/lib/postgresql' ]]
echo 'OK: rede desativada, sem portas publicadas, sem bind mount e sem modo privilegiado.'
mark network
docker_cmd start "$container" >/dev/null

psql_run() {
  local role="$1" db="$2"
  shift 2
  docker_cmd exec -i --env PGPASSWORD --env PGCONNECT_TIMEOUT=5 "$container" \
    psql -X -w -qAt -h 127.0.0.1 -p 5432 -U "$role" -d "$db" \
    -v ON_ERROR_STOP=1 "$@"
}

ready=0
for _ in $(seq 1 60); do
  if [[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SELECT 1' 2>/dev/null)" == 1 ]]; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" == 1 ]] || { echo 'PostgreSQL não ficou disponível.' >&2; exit 1; }
[[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SHOW server_version_num')" == 180007 ]]
[[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SHOW listen_addresses')" == 127.0.0.1 ]]
[[ "$(PGPASSWORD="$admin_password" psql_run postgres postgres -c 'SHOW server_encoding')" == UTF8 ]]
echo 'OK: PostgreSQL 18.7, UTF8 e loopback autenticado.'
mark server

# Somente valores hexadecimais gerados acima entram no SQL, por stdin.
# Não imprimir SQL nem saída de erro que possa conter a senha.
if ! {
  printf "CREATE ROLE ntc_cms_identity_poc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$owner_password"
  printf '%s\n' 'CREATE DATABASE ntc_cms_identity_poc OWNER ntc_cms_identity_poc;'
  printf '%s\n' 'REVOKE ALL ON DATABASE ntc_cms_identity_poc FROM PUBLIC;'
} | PGPASSWORD="$admin_password" psql_run postgres postgres >/dev/null 2>&1; then
  echo 'Falha no provisionamento do banco experimental.' >&2
  exit 1
fi

identity="$(PGPASSWORD="$owner_password" psql_run "$database" "$database" <<'SQL'
SELECT current_user = 'ntc_cms_identity_poc'
  AND session_user = current_user
  AND current_database() = 'ntc_cms_identity_poc'
  AND inet_server_addr() = inet '127.0.0.1'
  AND inet_server_port() = 5432
  AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
  AND NOT rolreplication AND NOT rolbypassrls AND rolcanlogin
FROM pg_roles WHERE rolname = current_user;
SQL
)"
[[ "$identity" == t ]]
echo 'OK: conexão real do proprietário sem privilégios administrativos.'
mark owner

acl="$(PGPASSWORD="$admin_password" psql_run postgres "$database" <<'SQL'
SELECT datdba = 'ntc_cms_identity_poc'::regrole
  AND NOT EXISTS (
    SELECT 1 FROM aclexplode(COALESCE(datacl, acldefault('d', datdba)))
    WHERE grantee = 0
  )
  AND NOT EXISTS (
    SELECT 1 FROM pg_auth_members
    WHERE member = 'ntc_cms_identity_poc'::regrole
  )
  AND to_regnamespace('ntc_identity') IS NULL
FROM pg_database WHERE datname = current_database();
SQL
)"
[[ "$acl" == t ]]
echo 'OK: banco exclusivo, PUBLIC revogado, sem memberships e sem schema de identidade.'
mark database-acl

# A senha do administrador não autentica o proprietário.
if rejected="$(PGPASSWORD="$admin_password" psql_run "$database" "$database" -c 'SELECT 1' 2>&1)"; then
  echo 'Credencial de outra role foi aceita indevidamente.' >&2
  exit 1
fi
[[ "$rejected" == *'password authentication failed'* ]]
echo 'OK: credencial incorreta rejeitada.'
mark wrong-password
unset rejected

PGPASSWORD="$owner_password" psql_run "$database" "$database" <<'SQL'
DO $verify$
BEGIN
  BEGIN
    CREATE ROLE ntc_ci_forbidden;
    RAISE EXCEPTION 'Role de aplicação criou role indevidamente.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$verify$;
SQL
echo 'OK: criação de role recusada ao proprietário.'
mark role-denial
echo 'Infraestrutura PostgreSQL descartável validada.'

# EA.3: arquivos originais, transmitidos por stdin; nenhum bind mount.
sql_dir="$(cd -- "$(dirname -- "$0")/../../experiments/cms-identity/sql" && pwd -P)"

sql_as() {
  local role="$1" target="$2"
  shift 2
  case "$role" in
    postgres) PGPASSWORD="$admin_password" psql_run "$role" "$target" "$@" ;;
    ntc_cms_identity_poc) PGPASSWORD="$owner_password" psql_run "$role" "$target" "$@" ;;
    *) return 64 ;;
  esac
}

run_sql_file() {
  local role="$1" file="$2" expected="$3" output count
  if ! output="$(sql_as "$role" "$database" -f - < "$sql_dir/$file" 2>&1 >/dev/null)"; then
    printf 'SQL reprovado: %s\n%s\n' "$file" "$output" >&2
    exit 1
  fi
  count="$(grep -c 'NOTICE:  OK:' <<< "$output" || true)"
  [[ "$count" == "$expected" ]] || {
    printf 'Quantidade de evidências inesperada em %s: %s (esperado %s).\n' "$file" "$count" "$expected" >&2
    exit 1
  }
  if [[ "$count" != 0 ]]; then
    printf '%s\n' "$output"
  fi
  printf 'OK: %s (%s; %s grupos de evidências).\n' "$file" "$role" "$count"
}

reject_sql_file() {
  local role="$1" target="$2" file="$3" state="$4" output status
  if output="$(sql_as "$role" "$target" -v VERBOSITY=verbose -f - < "$sql_dir/$file" 2>&1 >/dev/null)"; then
    printf 'SQL indevidamente aceito: %s (%s/%s).\n' "$file" "$role" "$target" >&2
    exit 1
  else
    status=$?
  fi
  if [[ "$status" != 3 || "$output" != *"ERROR:  $state:"* ]]; then
    printf 'Rejeição inesperada: %s (exit %s; SQLSTATE esperado %s).\n%s\n' "$file" "$status" "$state" "$output" >&2
    exit 1
  fi
  printf 'OK: %s rejeitada (%s/%s; SQLSTATE %s).\n' "$file" "$role" "$target" "$state"
}

verify_empty() {
  local stage="$1" result
  result="$(sql_as "$database" "$database" <<'SQL'
SELECT count(*) = 1
  AND bool_and(singleton AND NOT initialized AND active_administrators = 0)
  AND NOT EXISTS (SELECT 1 FROM ntc_identity.accounts)
FROM ntc_identity.control;
SQL
)"
  [[ "$result" == t ]]
  if [[ "$stage" != 001 ]]; then
    [[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.invitations)')" == t ]]
  fi
  printf 'OK: estado vazio confirmado por nova conexão após %s.\n' "$stage"
}

# Cada guard original deve rejeitar outro banco e outra role.
reject_sql_file "$database" postgres 001_identity.sql P0001
reject_sql_file postgres "$database" 001_identity.sql P0001
run_sql_file "$database" 001_identity.sql 0
reject_sql_file "$database" "$database" 001_identity.sql 42P06
run_sql_file "$database" 001_identity_test.sql 9
verify_empty 001
mark migration-001

reject_sql_file "$database" postgres 002_invitations.sql P0001
reject_sql_file postgres "$database" 002_invitations.sql P0001
run_sql_file "$database" 002_invitations.sql 0
reject_sql_file "$database" "$database" 002_invitations.sql 42P07
run_sql_file "$database" 002_invitations_test.sql 7
verify_empty 002
mark migration-002

reject_sql_file postgres postgres 003_privileges.sql P0001
reject_sql_file "$database" "$database" 003_privileges.sql P0001
run_sql_file postgres 003_privileges.sql 1
reject_sql_file postgres "$database" 003_privileges.sql 42710
run_sql_file postgres 003_privileges_test.sql 6
verify_empty 003
mark migration-003

# A sessão administrativa simulada no teste 003 não substitui logins reais.
# Conferir por conexão separada as duas roles NOLOGIN e os grants persistidos.
result="$(sql_as postgres "$database" <<'SQL'
SELECT count(*) = 2
  AND bool_and(NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper
    AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
  AND NOT EXISTS (
    SELECT 1 FROM pg_auth_members
    WHERE roleid IN ('ntc_cms_identity_issuer_poc'::regrole, 'ntc_cms_identity_consumer_poc'::regrole)
       OR member IN ('ntc_cms_identity_issuer_poc'::regrole, 'ntc_cms_identity_consumer_poc'::regrole)
  )
  AND has_function_privilege('ntc_cms_identity_issuer_poc',
    'ntc_identity.issue_invitation(uuid,bigint,text,text,bytea)', 'EXECUTE')
  AND has_function_privilege('ntc_cms_identity_issuer_poc',
    'ntc_identity.revoke_invitation(uuid,bigint,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('ntc_cms_identity_issuer_poc',
    'ntc_identity.consume_invitation(text)', 'EXECUTE')
  AND has_function_privilege('ntc_cms_identity_consumer_poc',
    'ntc_identity.consume_invitation(text)', 'EXECUTE')
  AND NOT has_function_privilege('ntc_cms_identity_consumer_poc',
    'ntc_identity.issue_invitation(uuid,bigint,text,text,bytea)', 'EXECUTE')
  AND NOT has_function_privilege('ntc_cms_identity_consumer_poc',
    'ntc_identity.revoke_invitation(uuid,bigint,uuid)', 'EXECUTE')
FROM pg_roles WHERE rolname IN ('ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc');
SQL
)"
[[ "$result" == t ]]
echo 'OK: roles de capacidade e grants persistidos após rollback dos testes.'
mark capability-acl
echo 'EA.3: 3 migrations, 22 grupos de testes SQL, 9 rejeições esperadas e 3 verificações de estado aprovados.'

# 03C.2A: fatores MFA; manter as três migrations anteriores e suas evidências.
reject_sql_file "$database" postgres 004_totp_factors.sql P0001
reject_sql_file postgres "$database" 004_totp_factors.sql P0001
run_sql_file "$database" 004_totp_factors.sql 0
reject_sql_file "$database" "$database" 004_totp_factors.sql 42P07
run_sql_file "$database" 004_totp_factors_test.sql 6
verify_empty 004
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors)')" == t ]]
mark migration-004
echo '03C.2A: migration MFA e seis grupos SQL aprovados.'

# 03C.2B.1: desafios MFA e consumo atômico.
reject_sql_file "$database" postgres 005_mfa_challenges.sql P0001
reject_sql_file postgres "$database" 005_mfa_challenges.sql P0001
run_sql_file "$database" 005_mfa_challenges.sql 0
reject_sql_file "$database" "$database" 005_mfa_challenges.sql 42P07
run_sql_file "$database" 005_mfa_challenges_test.sql 6
verify_empty 005
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges) AND NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors)')" == t ]]
mark migration-005

# 03C.2B.3A: capacidades sem login e sem acesso direto.
reject_sql_file postgres postgres 006_mfa_capabilities.sql P0001
reject_sql_file "$database" "$database" 006_mfa_capabilities.sql P0001
run_sql_file postgres 006_mfa_capabilities.sql 1
reject_sql_file postgres "$database" 006_mfa_capabilities.sql 42710
run_sql_file postgres 006_mfa_capabilities_test.sql 7
verify_empty 006
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges) AND NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors)')" == t ]]
mark migration-006

# 03C.2B.3B.1: registro e orçamento de uso, sem material criptográfico.
reject_sql_file "$database" postgres 007_mfa_key_registry.sql P0001
reject_sql_file postgres "$database" 007_mfa_key_registry.sql P0001
run_sql_file "$database" 007_mfa_key_registry.sql 0
reject_sql_file "$database" "$database" 007_mfa_key_registry.sql 42P07
run_sql_file "$database" 007_mfa_key_registry_test.sql 6
verify_empty 007
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions) AND (SELECT count(*) FROM ntc_identity.mfa_key_control WHERE singleton) = 1')" == t ]]
mark migration-007

# 03C.2B.3B.2A: reserva vinculada e publicação protegida.
reject_sql_file "$database" postgres 008_mfa_enrollment.sql P0001
reject_sql_file postgres "$database" 008_mfa_enrollment.sql P0001
run_sql_file "$database" 008_mfa_enrollment.sql 0
reject_sql_file "$database" "$database" 008_mfa_enrollment.sql 42P07
run_sql_file "$database" 008_mfa_enrollment_test.sql 6
verify_empty 008
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations) AND NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions) AND NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors)')" == t ]]
mark migration-008

# 03C.2B.3B.3A: barreira de recuperação e inventário conservador.
reject_sql_file "$database" postgres 009_mfa_key_recovery.sql P0001
reject_sql_file postgres "$database" 009_mfa_key_recovery.sql P0001
run_sql_file "$database" 009_mfa_key_recovery.sql 0
reject_sql_file "$database" "$database" 009_mfa_key_recovery.sql 42701
run_sql_file "$database" 009_mfa_key_recovery_test.sql 6
verify_empty 009
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries) AND EXISTS (SELECT 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked AND recovery_epoch = 0 AND last_recovery_floor = 0)')" == t ]]
mark migration-009

reject_sql_file "$database" postgres 010_mfa_keyed_verification.sql P0001
reject_sql_file postgres "$database" 010_mfa_keyed_verification.sql P0001
run_sql_file "$database" 010_mfa_keyed_verification.sql 0
reject_sql_file "$database" "$database" 010_mfa_keyed_verification.sql 42723
run_sql_file "$database" 010_mfa_keyed_verification_test.sql 4
verify_empty 010
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors) AND NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges) AND NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)')" == t ]]
mark migration-010

# EA.4: processos Node no runner; cada sessão psql no mesmo contêiner isolado.
runner="$(cd -- "$sql_dir/.." && pwd -P)/concurrency.mjs"
run_node_poc() {
  local entry="$1"
  if [[ "$local_mode" == 1 ]]; then
    node "$entry" --local-docker-poc "$container"
  else
    node "$entry" --ci-poc "$container"
  fi
}
if output="$(PGPASSWORD="$owner_password" run_node_poc "$runner")"; then
  printf '%s\n' "$output"
else
  printf '%s\n' "$output"
  echo 'Falha na suíte de concorrência PostgreSQL.' >&2
  exit 1
fi
[[ "$(grep -c '^  Bloqueio real observado; resultado das duas conexões conferido\.$' <<< "$output" || true)" == 27 ]]
grep -Fxq '12/12 cenários concorrentes de identidade e convites aprovados.' <<< "$output"
grep -Fxq '5/5 cenários concorrentes de MFA aprovados.' <<< "$output"
grep -Fxq '3/3 cenários concorrentes de desafios MFA aprovados.' <<< "$output"
grep -Fxq '20/20 cenários concorrentes aprovados.' <<< "$output"
grep -Fxq '3/3 cenários concorrentes de registro de chaves aprovados.' <<< "$output"
grep -Fxq '23/23 cenários concorrentes aprovados.' <<< "$output"
grep -Fxq '2/2 cenários concorrentes de publicação MFA aprovados.' <<< "$output"
grep -Fxq '25/25 cenários concorrentes aprovados.' <<< "$output"
grep -Fxq '2/2 cenários concorrentes de recuperação de chaves aprovados.' <<< "$output"
grep -Fxq '27/27 cenários concorrentes aprovados.' <<< "$output"
grep -Fxq 'Esquema temporário removido; ntc_identity permanece vazio.' <<< "$output"
mark concurrency
[[ "$(grep -c '^OK MFA integrado:' <<< "$output" || true)" == 6 ]]
mark mfa-verifier
[[ "$(grep -c '^OK inscrição Node:' <<< "$output" || true)" == 3 ]]
mark mfa-enrollment-service
[[ "$(grep -c '^OK reconciliação externa:' <<< "$output" || true)" == 3 ]]
mark mfa-key-reconciliation
verify_empty concurrency
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors)')" == t ]]
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)')" == t ]]
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions) AND (SELECT count(*) FROM ntc_identity.mfa_key_control WHERE singleton) = 1')" == t ]]
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations)')" == t ]]
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries) AND EXISTS (SELECT 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked AND recovery_epoch = 0 AND last_recovery_floor = 0)')" == t ]]
mark empty-schema
[[ "$(sql_as "$database" "$database" -c "SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname ~ '^ntc_identity_test_')")" == t ]]
mark temporary-schema

# Autoridade de metadados em banco e role distintos, no mesmo contêiner descartável.
authority_database='ntc_cms_authority_poc'
authority_password="$(openssl rand -hex 32)"
[[ "$authority_password" =~ ^[a-f0-9]{64}$ ]]
[[ "$authority_password" != "$admin_password" && "$authority_password" != "$owner_password" ]]
if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$authority_password"; fi
if ! {
  printf "CREATE ROLE ntc_cms_authority_poc LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$authority_password"
  printf '%s\n' 'CREATE DATABASE ntc_cms_authority_poc OWNER ntc_cms_authority_poc;'
  printf '%s\n' 'REVOKE ALL ON DATABASE ntc_cms_authority_poc FROM PUBLIC;'
} | PGPASSWORD="$admin_password" psql_run postgres postgres >/dev/null 2>&1; then
  echo 'Falha no provisionamento da autoridade experimental.' >&2
  exit 1
fi

authority_dir="$(cd -- "$sql_dir/../../cms-authority/sql" && pwd -P)"
authority_sql() {
  PGPASSWORD="$authority_password" psql_run "$authority_database" "$authority_database" "$@"
}

[[ "$(authority_sql -c "SELECT NOT has_database_privilege(current_user, 'ntc_cms_identity_poc', 'CONNECT') AND NOT has_database_privilege('ntc_cms_identity_poc', current_database(), 'CONNECT')")" == t ]]
if rejected="$(PGPASSWORD="$owner_password" psql_run "$database" "$authority_database" -c 'SELECT 1' 2>&1)"; then
  echo 'Identidade obteve conexão indevida à autoridade.' >&2
  exit 1
fi
[[ "$rejected" == *'permission denied for database'* ]]
unset rejected
if rejected="$(PGPASSWORD="$authority_password" psql_run "$authority_database" "$database" -c 'SELECT 1' 2>&1)"; then
  echo 'Autoridade obteve conexão indevida à identidade.' >&2
  exit 1
fi
[[ "$rejected" == *'permission denied for database'* ]]
unset rejected
echo 'OK autoridade: isolamento de roles e bancos em conexões reais'

# Guard deve rejeitar proprietário no banco incorreto e administrador no banco correto.
if rejected="$(PGPASSWORD="$authority_password" psql_run "$authority_database" postgres -v VERBOSITY=verbose -f - < "$authority_dir/001_authority.sql" 2>&1)"; then
  echo 'Guard de banco da autoridade falhou.' >&2
  exit 1
fi
[[ "$rejected" == *'ERROR:  P0001:'* ]]
if rejected="$(PGPASSWORD="$admin_password" psql_run postgres "$authority_database" -v VERBOSITY=verbose -f - < "$authority_dir/001_authority.sql" 2>&1)"; then
  echo 'Guard de role da autoridade falhou.' >&2
  exit 1
fi
[[ "$rejected" == *'ERROR:  P0001:'* ]]
unset rejected
authority_sql -f - < "$authority_dir/001_authority.sql"
if rejected="$(authority_sql -v VERBOSITY=verbose -f - < "$authority_dir/001_authority.sql" 2>&1)"; then
  echo 'Migration de autoridade repetida indevidamente.' >&2
  exit 1
fi
[[ "$rejected" == *'ERROR:  42P06:'* ]]
unset rejected
echo 'OK autoridade: migration e três rejeições esperadas'

if ! authority_output="$(authority_sql -f - < "$authority_dir/001_authority_test.sql" 2>&1 >/dev/null)"; then
  printf 'Testes de autoridade reprovados.\n%s\n' "$authority_output" >&2
  exit 1
fi
[[ "$(grep -c 'NOTICE:  OK:' <<< "$authority_output" || true)" == 6 ]]
printf '%s\n' "$authority_output"
mark authority-metadata

# Reinicialização ordenada do servidor com o volume original; não é crash test.
docker_cmd restart --time 10 "$container" >/dev/null
ready=0
for _ in $(seq 1 60); do
  if [[ "$(authority_sql -c 'SELECT 1' 2>/dev/null)" == 1 ]]; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" == 1 ]]
[[ "$(authority_sql -c 'SELECT EXISTS (SELECT 1 FROM ntc_authority.control WHERE singleton AND high_water = 3 AND active_version = 3 AND attempt IS NULL AND candidate_version IS NULL) AND (SELECT count(*) FROM ntc_authority.key_versions) = 3 AND EXISTS (SELECT 1 FROM ntc_authority.key_versions WHERE version = 2 AND activated_at IS NULL AND reserved_uses = 0) AND EXISTS (SELECT 1 FROM ntc_authority.key_versions WHERE version = 3 AND reserved_uses = 2)')" == t ]]
[[ "$(authority_sql -c 'SELECT ntc_authority.reserve_use(version, key_id) FROM ntc_authority.key_versions WHERE version = 3')" == 3 ]]
verify_empty authority-restart
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions) AND NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries)')" == t ]]
echo 'OK autoridade: histórico, versão e orçamento preservados após reinicialização'
mark authority-restart

# Capacidade SQL criada por operador; as roles de capacidade permanecem NOLOGIN.
authority_admin() {
  PGPASSWORD="$admin_password" psql_run postgres "$authority_database" "$@"
}
if rejected="$(PGPASSWORD="$admin_password" psql_run postgres postgres -v VERBOSITY=verbose -f - < "$authority_dir/002_authority_capabilities.sql" 2>&1)"; then
  echo 'Guard de banco da migration de capacidades falhou.' >&2
  exit 1
fi
[[ "$rejected" == *'ERROR:  P0001:'* ]]
if rejected="$(authority_sql -v VERBOSITY=verbose -f - < "$authority_dir/002_authority_capabilities.sql" 2>&1)"; then
  echo 'Guard de role da migration de capacidades falhou.' >&2
  exit 1
fi
[[ "$rejected" == *'ERROR:  P0001:'* ]]
authority_admin -f - < "$authority_dir/002_authority_capabilities.sql"
if rejected="$(authority_admin -v VERBOSITY=verbose -f - < "$authority_dir/002_authority_capabilities.sql" 2>&1)"; then
  echo 'Migration de capacidades repetida indevidamente.' >&2
  exit 1
fi
[[ "$rejected" == *'ERROR:  42710:'* ]]
unset rejected
if ! authority_output="$(authority_admin -f - < "$authority_dir/002_authority_capabilities_test.sql" 2>&1 >/dev/null)"; then
  printf 'Matriz de capacidades reprovada.\n%s\n' "$authority_output" >&2
  exit 1
fi
[[ "$(grep -c 'NOTICE:  OK:' <<< "$authority_output" || true)" == 4 ]]
printf '%s\n' "$authority_output"
mark authority-capabilities

# Logins descartáveis com uma única membership herdada e sem SET ROLE.
fence_password="$(openssl rand -hex 32)"
recovery_password="$(openssl rand -hex 32)"
usage_password="$(openssl rand -hex 32)"
for password in "$fence_password" "$recovery_password" "$usage_password"; do
  [[ "$password" =~ ^[a-f0-9]{64}$ ]]
  if [[ "$local_mode" == 0 ]]; then echo "::add-mask::$password"; fi
done
unset password
[[ "$(printf '%s\n' "$admin_password" "$owner_password" "$authority_password" "$fence_password" "$recovery_password" "$usage_password" | sort -u | wc -l)" == 6 ]]
if ! {
  printf "CREATE ROLE ntc_authority_fence_login_poc LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$fence_password"
  printf "CREATE ROLE ntc_authority_recovery_login_poc LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$recovery_password"
  printf "CREATE ROLE ntc_authority_usage_login_poc LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$usage_password"
  printf '%s\n' 'GRANT ntc_authority_fence_poc TO ntc_authority_fence_login_poc WITH INHERIT TRUE, SET FALSE;'
  printf '%s\n' 'GRANT ntc_authority_recovery_poc TO ntc_authority_recovery_login_poc WITH INHERIT TRUE, SET FALSE;'
  printf '%s\n' 'GRANT ntc_authority_usage_poc TO ntc_authority_usage_login_poc WITH INHERIT TRUE, SET FALSE;'
} | authority_admin >/dev/null 2>&1; then
  echo 'Falha ao provisionar logins de capacidades.' >&2
  exit 1
fi

capability_sql() {
  local capability="$1"
  shift
  case "$capability" in
    fence) PGPASSWORD="$fence_password" psql_run ntc_authority_fence_login_poc "$authority_database" "$@" ;;
    recovery) PGPASSWORD="$recovery_password" psql_run ntc_authority_recovery_login_poc "$authority_database" "$@" ;;
    usage) PGPASSWORD="$usage_password" psql_run ntc_authority_usage_login_poc "$authority_database" "$@" ;;
    *) return 64 ;;
  esac
}
reject_capability() {
  local capability="$1" sql="$2" output
  if output="$(capability_sql "$capability" -v VERBOSITY=verbose -c "$sql" 2>&1)"; then
    echo 'Operação não autorizada aceita pela capacidade.' >&2
    exit 1
  fi
  [[ "$output" == *'ERROR:  42501:'* ]]
}

for capability in fence recovery usage; do
  [[ "$(capability_sql "$capability" -c "SELECT current_user = 'ntc_authority_${capability}_login_poc' AND session_user = current_user AND NOT has_database_privilege(current_user, 'ntc_cms_identity_poc', 'CONNECT')")" == t ]]
  reject_capability "$capability" 'SELECT * FROM ntc_authority.control'
  reject_capability "$capability" 'UPDATE ntc_authority.key_versions SET reserved_uses = 0'
  reject_capability "$capability" 'SET ROLE ntc_cms_authority_poc'
  reject_capability "$capability" 'CREATE TEMP TABLE denied_fixture(id integer)'
done
reject_capability fence 'SELECT ntc_authority.claim()'
reject_capability fence 'SELECT ntc_authority.reserve_use(3, gen_random_uuid())'
reject_capability recovery 'SELECT ntc_authority.fence()'
reject_capability recovery 'SELECT ntc_authority.reserve_use(3, gen_random_uuid())'
reject_capability usage 'SELECT ntc_authority.fence()'
reject_capability usage 'SELECT ntc_authority.claim()'
reject_capability usage 'SELECT ntc_authority.recovery_inventory(gen_random_uuid())'
echo 'OK autoridade: três logins autenticados e 19 rejeições reais de privilégios'
mark authority-login-denials

authority_runner="$(cd -- "$authority_dir/.." && pwd -P)/authority-integration.mjs"
if authority_output="$(PGPASSWORD="$owner_password" NTC_AUTHORITY_POC_PASSWORD="$authority_password" NTC_AUTHORITY_FENCE_PASSWORD="$fence_password" NTC_AUTHORITY_RECOVERY_PASSWORD="$recovery_password" NTC_AUTHORITY_USAGE_PASSWORD="$usage_password" run_node_poc "$authority_runner")"; then
  printf '%s\n' "$authority_output"
else
  printf '%s\n' "$authority_output"
  echo 'Falha na integração da autoridade durável.' >&2
  exit 1
fi
[[ "$(grep -c '^OK adaptador autoridade:' <<< "$authority_output" || true)" == 4 ]]
grep -Fxq 'OK adaptador autoridade: bloqueio real e tentativa exclusiva' <<< "$authority_output"
grep -Fxq 'OK adaptador autoridade: reservas concorrentes distintas e duráveis' <<< "$authority_output"
verify_empty authority-adapter
[[ "$(sql_as "$database" "$database" -c 'SELECT NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions) AND NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries)')" == t ]]
[[ "$(sql_as "$database" "$database" -c "SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname ~ '^ntc_identity_test_')")" == t ]]
mark authority-adapter
[[ "$(grep -c '^OK provedor MFA:' <<< "$authority_output" || true)" == 3 ]]
grep -Fxq 'OK provedor MFA: cifra após reserva durável' <<< "$authority_output"
grep -Fxq 'OK provedor MFA: bloqueio de cifra e leitura histórica' <<< "$authority_output"
grep -Fxq 'OK provedor MFA: nova versão e leitura anterior após reconciliação' <<< "$authority_output"
mark authority-provider
[[ "$(grep -c '^OK MFA com provedor:' <<< "$authority_output" || true)" == 3 ]]
grep -Fxq 'OK MFA com provedor: inscrição com duas reservas confirmadas' <<< "$authority_output"
grep -Fxq 'OK MFA com provedor: falha de decifragem não consome desafio' <<< "$authority_output"
grep -Fxq 'OK MFA com provedor: versão histórica e consumo concorrente exclusivo' <<< "$authority_output"
mark authority-mfa-service
[[ "$(grep -c '^OK operações MFA:' <<< "$authority_output" || true)" == 1 ]]
grep -Fxq 'OK operações MFA: timeout preserva desafio e descarta segredo tardio' <<< "$authority_output"
mark authority-provider-operations
unset authority_password fence_password recovery_password usage_password
echo '03C.2B.3B.3A: 27 cenários concorrentes, 27 bloqueios reais e limpeza independente aprovados.'
