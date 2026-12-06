\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF current_database() <> 'ntc_cms_identity_poc'
    OR current_user <> 'postgres' OR session_user <> 'postgres'
    OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
    OR inet_server_port() IS DISTINCT FROM 5432
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper)
    OR NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = 'ntc_cms_identity_poc'
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_database WHERE datname = current_database()
        AND datdba = 'ntc_cms_identity_poc'::regrole
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_namespace WHERE nspname = 'ntc_identity'
        AND nspowner = 'ntc_cms_identity_poc'::regrole
    )
  THEN
    RAISE EXCEPTION 'Banco experimental ou operador não autorizado.';
  END IF;
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$guard$;

-- Roles globais ao cluster, exclusivas deste experimento. Não reutilizar roles existentes.
CREATE ROLE ntc_cms_identity_issuer_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ntc_cms_identity_consumer_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- Nenhuma associação, senha ou CONNECT é concedida a estas roles.
SET LOCAL ROLE ntc_cms_identity_poc;

REVOKE ALL ON SCHEMA ntc_identity FROM PUBLIC,
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
REVOKE ALL ON ALL TABLES IN SCHEMA ntc_identity FROM PUBLIC,
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA ntc_identity FROM PUBLIC,
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ntc_identity FROM PUBLIC,
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;

-- Default global do proprietário apenas neste banco, inclusive novos schemas.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Somente estas três operações executam com os privilégios do dono não superusuário.
-- Corpos usam nomes qualificados; não há SQL dinâmico ou input no search_path.
ALTER FUNCTION ntc_identity.issue_invitation(uuid, bigint, text, text, bytea)
  SECURITY DEFINER SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_identity.revoke_invitation(uuid, bigint, uuid)
  SECURITY DEFINER SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_identity.consume_invitation(text)
  SECURITY DEFINER SET search_path = pg_catalog, pg_temp;

GRANT USAGE ON SCHEMA ntc_identity TO
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
GRANT EXECUTE ON FUNCTION ntc_identity.issue_invitation(uuid, bigint, text, text, bytea)
  TO ntc_cms_identity_issuer_poc;
GRANT EXECUTE ON FUNCTION ntc_identity.revoke_invitation(uuid, bigint, uuid)
  TO ntc_cms_identity_issuer_poc;
GRANT EXECUTE ON FUNCTION ntc_identity.consume_invitation(text)
  TO ntc_cms_identity_consumer_poc;

RESET ROLE;

DO $verify$
DECLARE
  target_role name;
  proc record;
BEGIN
  FOR target_role IN SELECT unnest(ARRAY[
    'ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc'
  ]::name[]) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = target_role
        AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper
        AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    ) OR EXISTS (
      SELECT 1 FROM pg_auth_members
      WHERE roleid = target_role::regrole OR member = target_role::regrole
    ) OR has_database_privilege(target_role, current_database(), 'CONNECT,CREATE,TEMP')
      OR NOT has_schema_privilege(target_role, 'ntc_identity', 'USAGE')
      OR has_schema_privilege(target_role, 'ntc_identity', 'CREATE')
      OR EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'ntc_identity' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND (has_table_privilege(target_role, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(target_role, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
      )
    THEN
      RAISE EXCEPTION 'Privilégios inesperados em role experimental.';
    END IF;
    FOR proc IN
      SELECT p.oid, p.proname, p.proowner, p.prosecdef, p.proconfig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'ntc_identity'
    LOOP
      IF proc.proowner <> 'ntc_cms_identity_poc'::regrole
        OR proc.prosecdef IS DISTINCT FROM (proc.oid IN (
          'ntc_identity.issue_invitation(uuid,bigint,text,text,bytea)'::regprocedure,
          'ntc_identity.revoke_invitation(uuid,bigint,uuid)'::regprocedure,
          'ntc_identity.consume_invitation(text)'::regprocedure
        ))
        OR (proc.prosecdef AND NOT coalesce(proc.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'], false))
        OR has_function_privilege(target_role, proc.oid, 'EXECUTE') IS DISTINCT FROM (
          (target_role = 'ntc_cms_identity_issuer_poc' AND proc.oid IN (
            'ntc_identity.issue_invitation(uuid,bigint,text,text,bytea)'::regprocedure,
            'ntc_identity.revoke_invitation(uuid,bigint,uuid)'::regprocedure
          )) OR (target_role = 'ntc_cms_identity_consumer_poc'
            AND proc.oid = 'ntc_identity.consume_invitation(text)'::regprocedure)
        )
        OR has_function_privilege(target_role, proc.oid, 'EXECUTE WITH GRANT OPTION')
      THEN
        RAISE EXCEPTION 'Permissão inesperada na função %.', proc.proname;
      END IF;
    END LOOP;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE n.nspname = 'ntc_identity' AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Função acessível a PUBLIC.';
  END IF;
  RAISE NOTICE 'OK: matriz de privilégios, proprietários e funções restritas';
END;
$verify$;
COMMIT;
