\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL synchronous_commit = on;

DO $guard$
BEGIN
  IF current_database() <> 'ntc_cms_authority_poc'
    OR current_user <> 'ntc_cms_authority_poc'
    OR session_user <> current_user
    OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
    OR inet_server_port() IS DISTINCT FROM 5432
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles
      WHERE rolname = current_user
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls
    )
  THEN
    RAISE EXCEPTION 'Banco experimental de autoridade não autorizado.';
  END IF;
END;
$guard$;

CREATE SCHEMA ntc_authority;
REVOKE ALL ON SCHEMA ntc_authority FROM PUBLIC;

-- Somente identidades opacas e orçamento. Não há material criptográfico.
CREATE TABLE ntc_authority.key_versions (
  version integer PRIMARY KEY CHECK (version >= 1),
  key_id uuid NOT NULL UNIQUE,
  reserved_uses bigint NOT NULL DEFAULT 0 CHECK (reserved_uses BETWEEN 0 AND 1048576),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  activated_at timestamptz,
  CHECK (activated_at IS NULL OR activated_at >= created_at)
);

CREATE TABLE ntc_authority.control (
  singleton boolean PRIMARY KEY CHECK (singleton),
  high_water integer NOT NULL DEFAULT 0 CHECK (high_water >= 0),
  active_version integer REFERENCES ntc_authority.key_versions(version),
  attempt uuid,
  candidate_version integer REFERENCES ntc_authority.key_versions(version),
  CHECK (active_version IS NULL OR active_version = high_water),
  CHECK (active_version IS NULL OR attempt IS NULL),
  CHECK (candidate_version IS NULL OR (attempt IS NOT NULL AND candidate_version = high_water))
);
INSERT INTO ntc_authority.control(singleton) VALUES (true);

CREATE FUNCTION ntc_authority.guard_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Histórico de autoridade imutável.';
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version
    OR NEW.key_id IS DISTINCT FROM OLD.key_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR (OLD.activated_at IS NOT NULL AND NEW.activated_at IS DISTINCT FROM OLD.activated_at)
    OR NEW.reserved_uses < OLD.reserved_uses
    OR (NEW.activated_at IS NULL AND NEW.reserved_uses <> 0)
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Histórico de autoridade imutável.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER key_history_guard BEFORE UPDATE OR DELETE ON ntc_authority.key_versions
FOR EACH ROW EXECUTE FUNCTION ntc_authority.guard_history();
CREATE TRIGGER key_history_no_truncate BEFORE TRUNCATE ON ntc_authority.key_versions
FOR EACH STATEMENT EXECUTE FUNCTION ntc_authority.guard_history();

CREATE FUNCTION ntc_authority.fence()
RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  UPDATE ntc_authority.control SET active_version = NULL, attempt = NULL, candidate_version = NULL
  WHERE singleton;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
END;
$function$;

CREATE FUNCTION ntc_authority.claim()
RETURNS uuid
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  token uuid;
BEGIN
  UPDATE ntc_authority.control SET attempt = gen_random_uuid()
  WHERE singleton AND active_version IS NULL AND attempt IS NULL
  RETURNING attempt INTO token;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  RETURN token;
END;
$function$;

-- Identidade provisionada pelo futuro KMS. O coordenador é confiável.
CREATE FUNCTION ntc_authority.stage(p_attempt uuid, p_key_id uuid)
RETURNS integer
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  next_version integer;
BEGIN
  SELECT high_water + 1 INTO next_version FROM ntc_authority.control
  WHERE singleton AND active_version IS NULL AND attempt = p_attempt
    AND candidate_version IS NULL AND high_water < 2147483647 FOR UPDATE;
  IF NOT FOUND OR p_key_id IS NULL OR EXISTS (
    SELECT 1 FROM ntc_authority.key_versions WHERE key_id = p_key_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  INSERT INTO ntc_authority.key_versions(version, key_id) VALUES (next_version, p_key_id);
  UPDATE ntc_authority.control SET high_water = next_version, candidate_version = next_version
  WHERE singleton;
  RETURN next_version;
END;
$function$;

-- A confirmação SQL de recuperação é responsabilidade do coordenador externo.
CREATE FUNCTION ntc_authority.activate(p_attempt uuid, p_version integer, p_key_id uuid)
RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  PERFORM 1 FROM ntc_authority.control WHERE singleton AND active_version IS NULL
    AND attempt = p_attempt AND candidate_version = p_version FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  UPDATE ntc_authority.key_versions SET activated_at = clock_timestamp()
  WHERE version = p_version AND key_id = p_key_id AND activated_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  UPDATE ntc_authority.control
  SET active_version = p_version, attempt = NULL, candidate_version = NULL WHERE singleton;
END;
$function$;

CREATE FUNCTION ntc_authority.reserve_use(p_version integer, p_key_id uuid)
RETURNS bigint
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  ordinal bigint;
BEGIN
  PERFORM 1 FROM ntc_authority.control WHERE singleton AND active_version = p_version FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  UPDATE ntc_authority.key_versions SET reserved_uses = reserved_uses + 1
  WHERE version = p_version AND key_id = p_key_id AND activated_at IS NOT NULL
    AND reserved_uses < 1048576 RETURNING reserved_uses INTO ordinal;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Autoridade indisponível.';
  END IF;
  RETURN ordinal;
END;
$function$;

REVOKE ALL ON ALL TABLES IN SCHEMA ntc_authority FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ntc_authority FROM PUBLIC;
COMMIT;
