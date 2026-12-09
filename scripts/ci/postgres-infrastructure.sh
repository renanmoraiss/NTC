#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077

# Exclusivo do job hospedado. Não conecta a Docker remoto ou banco do mantenedor.
if [[ "${CI:-}" != true || "${GITHUB_ACTIONS:-}" != true ||
      "${RUNNER_ENVIRONMENT:-}" != github-hosted || "${RUNNER_OS:-}" != Linux ||
      "${NTC_POSTGRES_CI:-}" != 1 || "$#" != 0 ]]; then
  echo 'Ambiente PostgreSQL CI não autorizado.' >&2
  exit 64
fi

unset DOCKER_HOST DOCKER_CONTEXT
image='postgres:18.7-alpine3.25@sha256:21972f924ebcc8ab732377382b38f1c8e192ec060c4a6e52fe6f593ee9b52272'
database='ntc_cms_identity_poc'
container=''
admin_password="$(openssl rand -hex 32)"
owner_password="$(openssl rand -hex 32)"
[[ "$admin_password" =~ ^[a-f0-9]{64}$ && "$owner_password" =~ ^[a-f0-9]{64}$ ]]
[[ "$admin_password" != "$owner_password" ]]
echo "::add-mask::$admin_password"
echo "::add-mask::$owner_password"

docker_cmd() {
  docker --host unix:///var/run/docker.sock "$@"
}

cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$container" ]]; then
    if docker_cmd rm -fv "$container" >/dev/null; then
      echo 'OK: contêiner e volumes anônimos removidos.'
    else
      echo 'Falha na remoção do contêiner de teste.' >&2
      status=1
    fi
  fi
  unset admin_password owner_password PGPASSWORD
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

# A senha do administrador não autentica o proprietário.
if rejected="$(PGPASSWORD="$admin_password" psql_run "$database" "$database" -c 'SELECT 1' 2>&1)"; then
  echo 'Credencial de outra role foi aceita indevidamente.' >&2
  exit 1
fi
[[ "$rejected" == *'password authentication failed'* ]]
echo 'OK: credencial incorreta rejeitada.'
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
echo 'Infraestrutura PostgreSQL descartável validada; migrations não executadas.'
