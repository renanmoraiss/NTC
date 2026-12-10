\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF current_database() <> 'ntc_cms_identity_poc'
    OR current_user <> 'ntc_cms_identity_poc'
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
    RAISE EXCEPTION 'Banco experimental de identidade não autorizado.';
  END IF;
END;
$guard$;

-- Registro experimental: não registra ou migra fatores existentes.
DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$empty$;

-- O registro não contém chave, segredo, envelope nem credencial de KMS.
CREATE TABLE ntc_identity.mfa_key_control (
  singleton boolean PRIMARY KEY CHECK (singleton)
);
INSERT INTO ntc_identity.mfa_key_control(singleton) VALUES (true);

CREATE TABLE ntc_identity.mfa_key_versions (
  version integer PRIMARY KEY CHECK (version >= 1),
  key_id uuid NOT NULL UNIQUE,
  state text NOT NULL CHECK (state IN ('active', 'decrypt_only')),
  reserved_uses bigint NOT NULL DEFAULT 0 CHECK (reserved_uses BETWEEN 0 AND 1048576),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX mfa_key_one_active ON ntc_identity.mfa_key_versions ((true))
WHERE state = 'active';

CREATE FUNCTION ntc_identity.guard_mfa_key_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Versão de chave MFA imutável.';
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version
    OR NEW.key_id IS DISTINCT FROM OLD.key_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR OLD.state = 'decrypt_only'
    OR NEW.reserved_uses < OLD.reserved_uses
    OR (NEW.state = 'decrypt_only' AND NEW.reserved_uses <> OLD.reserved_uses)
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Versão de chave MFA imutável.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER mfa_key_version_guard
BEFORE UPDATE OR DELETE ON ntc_identity.mfa_key_versions
FOR EACH ROW EXECUTE FUNCTION ntc_identity.guard_mfa_key_version();
CREATE TRIGGER mfa_key_versions_no_truncate
BEFORE TRUNCATE ON ntc_identity.mfa_key_versions
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();
CREATE TRIGGER mfa_key_control_no_truncate
BEFORE TRUNCATE ON ntc_identity.mfa_key_control
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();

-- Invocadores experimentais confiáveis; nenhuma função é SECURITY DEFINER.
-- O identificador é opaco, único e deve apontar para material novo e exclusivo.
-- Esperado 0 significa bootstrap. Compare-and-set impede rotações perdidas.
CREATE FUNCTION ntc_identity.rotate_mfa_key(p_expected integer, p_key_id uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  latest integer;
BEGIN
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Registro de chave MFA indisponível.';
  END IF;
  SELECT coalesce(max(version), 0) INTO latest FROM ntc_identity.mfa_key_versions;
  IF p_expected IS DISTINCT FROM latest OR p_key_id IS NULL OR latest = 2147483647
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions WHERE key_id = p_key_id)
    OR (latest > 0 AND NOT EXISTS (
      SELECT 1 FROM ntc_identity.mfa_key_versions WHERE version = latest AND state = 'active'
    ))
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Registro de chave MFA indisponível.';
  END IF;
  IF latest > 0 THEN
    UPDATE ntc_identity.mfa_key_versions SET state = 'decrypt_only' WHERE version = latest;
  END IF;
  INSERT INTO ntc_identity.mfa_key_versions(version, key_id, state)
  VALUES (latest + 1, p_key_id, 'active');
  RETURN latest + 1;
END;
$function$;

-- Reserva antes da cifragem. Só uma reserva com COMMIT confirmado pode ser usada.
-- O ordinal é contabilidade, não um nonce. Não reutilizar após falha/timeout.
CREATE FUNCTION ntc_identity.reserve_mfa_key_use(p_version integer, p_key_id uuid)
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  ordinal bigint;
BEGIN
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Registro de chave MFA indisponível.';
  END IF;
  UPDATE ntc_identity.mfa_key_versions
  SET reserved_uses = reserved_uses + 1
  WHERE version = p_version AND key_id = p_key_id AND state = 'active'
    AND reserved_uses < 1048576
  RETURNING reserved_uses INTO ordinal;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Registro de chave MFA indisponível.';
  END IF;
  RETURN ordinal;
END;
$function$;

REVOKE ALL ON ntc_identity.mfa_key_control, ntc_identity.mfa_key_versions
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
  ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON FUNCTION ntc_identity.guard_mfa_key_version(),
  ntc_identity.rotate_mfa_key(integer, uuid), ntc_identity.reserve_mfa_key_use(integer, uuid)
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
  ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
COMMIT;
