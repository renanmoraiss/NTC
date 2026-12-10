\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL synchronous_commit = on;

DO $guard$
BEGIN
  IF current_database() <> 'ntc_cms_authority_poc'
    OR current_user <> 'postgres' OR session_user <> 'postgres'
    OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
    OR inet_server_port() IS DISTINCT FROM 5432
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper)
    OR NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = 'ntc_cms_authority_poc'
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_database WHERE datname = current_database()
        AND datdba = 'ntc_cms_authority_poc'::regrole
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_namespace WHERE nspname = 'ntc_authority'
        AND nspowner = 'ntc_cms_authority_poc'::regrole
    )
  THEN
    RAISE EXCEPTION 'Banco experimental ou operador de autoridade não autorizado.';
  END IF;
END;
$guard$;

DO $verify$
DECLARE
  capability text;
  relation record;
  proc record;
  allowed boolean;
BEGIN
  FOREACH capability IN ARRAY ARRAY[
    'ntc_authority_fence_poc', 'ntc_authority_recovery_poc', 'ntc_authority_usage_poc'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = capability
        AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper
        AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    ) OR EXISTS (
      SELECT 1 FROM pg_auth_members
      WHERE member = capability::regrole OR roleid = capability::regrole
    ) OR NOT has_database_privilege(capability, current_database(), 'CONNECT')
      OR has_database_privilege(capability, current_database(), 'CREATE,TEMP')
      OR has_database_privilege(capability, 'ntc_cms_identity_poc', 'CONNECT')
      OR NOT has_schema_privilege(capability, 'ntc_authority', 'USAGE')
      OR has_schema_privilege(capability, 'ntc_authority', 'CREATE')
    THEN RAISE EXCEPTION 'Role de autoridade incompatível.'; END IF;
    FOR relation IN
      SELECT c.oid FROM pg_class c
      WHERE c.relnamespace = 'ntc_authority'::regnamespace AND c.relkind IN ('r','p','v','m','f')
    LOOP
      IF has_table_privilege(capability, relation.oid,
          'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege(capability, relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
      THEN RAISE EXCEPTION 'Acesso direto indevido.'; END IF;
    END LOOP;
    FOR proc IN
      SELECT p.oid, p.proowner, p.prosecdef, p.proconfig FROM pg_proc p
      WHERE p.pronamespace = 'ntc_authority'::regnamespace
    LOOP
      allowed :=
        (capability = 'ntc_authority_fence_poc' AND proc.oid = 'ntc_authority.fence()'::regprocedure)
        OR (capability = 'ntc_authority_recovery_poc' AND proc.oid IN (
          'ntc_authority.claim()'::regprocedure, 'ntc_authority.lock_recovery(uuid)'::regprocedure,
          'ntc_authority.recovery_inventory(uuid)'::regprocedure,
          'ntc_authority.stage(uuid,uuid)'::regprocedure,
          'ntc_authority.activate(uuid,integer,uuid)'::regprocedure
        ))
        OR (capability = 'ntc_authority_usage_poc'
          AND proc.oid = 'ntc_authority.reserve_use(integer,uuid)'::regprocedure);
      IF proc.proowner <> 'ntc_cms_authority_poc'::regrole
        OR has_function_privilege(capability, proc.oid, 'EXECUTE') IS DISTINCT FROM allowed
        OR has_function_privilege(capability, proc.oid, 'EXECUTE WITH GRANT OPTION')
        OR (allowed AND (NOT proc.prosecdef
          OR NOT coalesce(proc.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'], false)))
      THEN RAISE EXCEPTION 'Permissão de função indevida.'; END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'OK: três capacidades sem login, memberships ou acesso direto';
  RAISE NOTICE 'OK: matriz exata de funções e search_path fixo';

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'ntc_authority'::regnamespace AND a.grantee = 0
  ) OR EXISTS (
    SELECT 1 FROM pg_class c
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    WHERE c.relnamespace = 'ntc_authority'::regnamespace AND c.relkind = 'r' AND a.grantee = 0
  ) THEN RAISE EXCEPTION 'Acesso PUBLIC indevido.'; END IF;
  RAISE NOTICE 'OK: PUBLIC sem acesso a funções ou tabelas';

  IF NOT EXISTS (
    SELECT 1 FROM ntc_authority.control WHERE singleton AND high_water = 3 AND active_version = 3
      AND attempt IS NULL AND candidate_version IS NULL
  ) OR (SELECT count(*) FROM ntc_authority.key_versions) <> 3
    OR NOT EXISTS (SELECT 1 FROM ntc_authority.key_versions WHERE version = 3 AND reserved_uses = 3)
  THEN RAISE EXCEPTION 'Migration alterou metadados anteriores.'; END IF;
  RAISE NOTICE 'OK: histórico e orçamento anteriores preservados';
END;
$verify$;
COMMIT;
