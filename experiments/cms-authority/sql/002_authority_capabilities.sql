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

CREATE ROLE ntc_authority_fence_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ntc_authority_recovery_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ntc_authority_usage_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE ntc_cms_authority_poc
TO ntc_authority_fence_poc, ntc_authority_recovery_poc, ntc_authority_usage_poc;

SET LOCAL ROLE ntc_cms_authority_poc;

-- O lock permanece na transação do chamador; não expõe o registro de controle.
CREATE FUNCTION ntc_authority.lock_recovery(p_attempt uuid)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  floor integer;
BEGIN
  SELECT high_water INTO floor FROM ntc_authority.control
  WHERE singleton AND active_version IS NULL AND attempt = p_attempt
    AND candidate_version IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  RETURN floor;
END;
$function$;

CREATE FUNCTION ntc_authority.recovery_inventory(p_attempt uuid)
RETURNS TABLE(version integer, key_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  PERFORM ntc_authority.lock_recovery(p_attempt);
  RETURN QUERY SELECT k.version, k.key_id FROM ntc_authority.key_versions k ORDER BY k.version;
END;
$function$;

ALTER FUNCTION ntc_authority.fence() SECURITY DEFINER;
ALTER FUNCTION ntc_authority.fence() SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_authority.claim() SECURITY DEFINER;
ALTER FUNCTION ntc_authority.claim() SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_authority.stage(uuid, uuid) SECURITY DEFINER;
ALTER FUNCTION ntc_authority.stage(uuid, uuid) SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_authority.activate(uuid, integer, uuid) SECURITY DEFINER;
ALTER FUNCTION ntc_authority.activate(uuid, integer, uuid) SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_authority.reserve_use(integer, uuid) SECURITY DEFINER;
ALTER FUNCTION ntc_authority.reserve_use(integer, uuid) SET search_path = pg_catalog, pg_temp;

REVOKE ALL ON SCHEMA ntc_authority
FROM PUBLIC, ntc_authority_fence_poc, ntc_authority_recovery_poc, ntc_authority_usage_poc;
REVOKE ALL ON ALL TABLES IN SCHEMA ntc_authority
FROM PUBLIC, ntc_authority_fence_poc, ntc_authority_recovery_poc, ntc_authority_usage_poc;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ntc_authority
FROM PUBLIC, ntc_authority_fence_poc, ntc_authority_recovery_poc, ntc_authority_usage_poc;
GRANT USAGE ON SCHEMA ntc_authority
TO ntc_authority_fence_poc, ntc_authority_recovery_poc, ntc_authority_usage_poc;
GRANT EXECUTE ON FUNCTION ntc_authority.fence() TO ntc_authority_fence_poc;
GRANT EXECUTE ON FUNCTION ntc_authority.claim(), ntc_authority.lock_recovery(uuid),
  ntc_authority.recovery_inventory(uuid), ntc_authority.stage(uuid, uuid),
  ntc_authority.activate(uuid, integer, uuid) TO ntc_authority_recovery_poc;
GRANT EXECUTE ON FUNCTION ntc_authority.reserve_use(integer, uuid) TO ntc_authority_usage_poc;
COMMIT;
