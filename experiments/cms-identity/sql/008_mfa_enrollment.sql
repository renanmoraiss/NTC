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

-- Reserva experimental: não altera fatores existentes.
DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$empty$;

CREATE TABLE ntc_identity.mfa_enrollment_reservations (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES ntc_identity.accounts(id),
  security_version bigint NOT NULL CHECK (security_version >= 1),
  factor_id uuid NOT NULL,
  key_version integer NOT NULL REFERENCES ntc_identity.mfa_key_versions(version),
  ordinal bigint NOT NULL CHECK (ordinal BETWEEN 1 AND 1048576),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz,
  UNIQUE (key_version, ordinal),
  CHECK (published_at IS NULL OR published_at >= created_at)
);

CREATE FUNCTION ntc_identity.guard_mfa_enrollment_reservation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reserva MFA imutável.';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id
    OR NEW.security_version IS DISTINCT FROM OLD.security_version
    OR NEW.factor_id IS DISTINCT FROM OLD.factor_id
    OR NEW.key_version IS DISTINCT FROM OLD.key_version
    OR NEW.ordinal IS DISTINCT FROM OLD.ordinal
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR OLD.published_at IS NOT NULL OR NEW.published_at IS NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reserva MFA imutável.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER mfa_enrollment_reservation_guard
BEFORE UPDATE OR DELETE ON ntc_identity.mfa_enrollment_reservations
FOR EACH ROW EXECUTE FUNCTION ntc_identity.guard_mfa_enrollment_reservation();
CREATE TRIGGER mfa_enrollment_reservations_no_truncate
BEFORE TRUNCATE ON ntc_identity.mfa_enrollment_reservations
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();

-- O serviço confiável confirma a reserva antes de qualquer cifragem.
CREATE FUNCTION ntc_identity.reserve_mfa_enrollment(
  p_id uuid, p_account uuid, p_security_version bigint, p_factor uuid
)
RETURNS TABLE (key_version integer, key_id uuid, ordinal text)
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  selected_key ntc_identity.mfa_key_versions%ROWTYPE;
  use_number bigint;
BEGIN
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Inscrição MFA indisponível.';
  END IF;
  SELECT k.* INTO selected_key FROM ntc_identity.mfa_key_versions k WHERE k.state = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Inscrição MFA indisponível.';
  END IF;
  PERFORM ntc_identity.require_totp_account(p_account, p_security_version);
  use_number := ntc_identity.reserve_mfa_key_use(selected_key.version, selected_key.key_id);
  INSERT INTO ntc_identity.mfa_enrollment_reservations(
    id, account_id, security_version, factor_id, key_version, ordinal
  ) VALUES (p_id, p_account, p_security_version, p_factor, selected_key.version, use_number);
  RETURN QUERY SELECT selected_key.version, selected_key.key_id, use_number::text;
END;
$function$;

-- Registro -> conta -> reserva/fator. O mesmo lock serializa rotação e publicação.
CREATE FUNCTION ntc_identity.publish_mfa_enrollment(
  p_id uuid, p_account uuid, p_security_version bigint, p_factor uuid,
  p_key_version integer, p_key_id uuid, p_nonce bytea, p_ciphertext bytea, p_auth_tag bytea
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  reservation ntc_identity.mfa_enrollment_reservations%ROWTYPE;
BEGIN
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM ntc_identity.mfa_key_versions k
    WHERE k.version = p_key_version AND k.key_id = p_key_id AND k.state = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Inscrição MFA indisponível.';
  END IF;
  PERFORM ntc_identity.require_totp_account(p_account, p_security_version);
  SELECT r.* INTO reservation FROM ntc_identity.mfa_enrollment_reservations r
  WHERE r.id = p_id AND r.account_id = p_account AND r.security_version = p_security_version
    AND r.factor_id = p_factor AND r.key_version = p_key_version FOR UPDATE;
  IF NOT FOUND OR reservation.published_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Inscrição MFA indisponível.';
  END IF;
  PERFORM ntc_identity.enroll_totp(p_account, p_security_version, p_factor, p_key_version,
    p_nonce, p_ciphertext, p_auth_tag);
  UPDATE ntc_identity.mfa_enrollment_reservations SET published_at = clock_timestamp()
  WHERE id = p_id;
  RETURN p_factor;
END;
$function$;

REVOKE ALL ON ntc_identity.mfa_enrollment_reservations
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
  ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON FUNCTION ntc_identity.guard_mfa_enrollment_reservation(),
  ntc_identity.reserve_mfa_enrollment(uuid, uuid, bigint, uuid),
  ntc_identity.publish_mfa_enrollment(uuid, uuid, bigint, uuid, integer, uuid, bytea, bytea, bytea)
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
  ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
COMMIT;
