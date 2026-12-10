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

-- Controle experimental: não altera fatores ou reservas existentes.
DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$empty$;

-- A barreira local não detecta restauração. O operador deve bloquear
-- o provedor externamente antes de restaurar ou reconciliar qualquer backup.
ALTER TABLE ntc_identity.mfa_key_control
  ADD COLUMN recovery_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN recovery_epoch bigint NOT NULL DEFAULT 0 CHECK (recovery_epoch >= 0),
  ADD COLUMN last_recovery_floor integer NOT NULL DEFAULT 0 CHECK (last_recovery_floor >= 0);

CREATE TABLE ntc_identity.mfa_key_recoveries (
  epoch bigint PRIMARY KEY CHECK (epoch >= 1),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  external_floor integer CHECK (external_floor >= 0),
  new_version integer UNIQUE REFERENCES ntc_identity.mfa_key_versions(version),
  CHECK (
    (completed_at IS NULL AND external_floor IS NULL AND new_version IS NULL)
    OR (completed_at IS NOT NULL AND external_floor IS NOT NULL
      AND new_version IS NOT NULL AND new_version > external_floor
      AND completed_at >= started_at)
  )
);

CREATE FUNCTION ntc_identity.guard_mfa_key_recovery()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Recuperação MFA imutável.';
  END IF;
  IF NEW.epoch IS DISTINCT FROM OLD.epoch
    OR NEW.started_at IS DISTINCT FROM OLD.started_at
    OR OLD.completed_at IS NOT NULL OR NEW.completed_at IS NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Recuperação MFA imutável.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER mfa_key_recovery_guard
BEFORE UPDATE OR DELETE ON ntc_identity.mfa_key_recoveries
FOR EACH ROW EXECUTE FUNCTION ntc_identity.guard_mfa_key_recovery();
CREATE TRIGGER mfa_key_recoveries_no_truncate
BEFORE TRUNCATE ON ntc_identity.mfa_key_recoveries
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();

CREATE FUNCTION ntc_identity.begin_mfa_key_recovery()
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  epoch_number bigint;
BEGIN
  UPDATE ntc_identity.mfa_key_control
  SET recovery_blocked = true, recovery_epoch = recovery_epoch + 1
  WHERE singleton AND NOT recovery_blocked AND recovery_epoch < 9223372036854775807
  RETURNING recovery_epoch INTO epoch_number;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Recuperação MFA indisponível.';
  END IF;
  INSERT INTO ntc_identity.mfa_key_recoveries(epoch) VALUES (epoch_number);
  RETURN epoch_number;
END;
$function$;

-- Piso deve vir de evidência independente do banco restaurado.
-- UUID deve identificar material novo, exclusivo e validado fora do SQL.
CREATE FUNCTION ntc_identity.complete_mfa_key_recovery(
  p_epoch bigint, p_external_floor integer, p_key_id uuid
)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  control_row ntc_identity.mfa_key_control%ROWTYPE;
  latest integer;
BEGIN
  SELECT * INTO control_row FROM ntc_identity.mfa_key_control WHERE singleton FOR UPDATE;
  IF NOT FOUND OR NOT control_row.recovery_blocked
    OR p_epoch IS DISTINCT FROM control_row.recovery_epoch
    OR p_external_floor IS NULL OR p_external_floor < control_row.last_recovery_floor
    OR p_external_floor >= 2147483647 OR p_key_id IS NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Recuperação MFA indisponível.';
  END IF;
  SELECT coalesce(max(version), 0) INTO latest FROM ntc_identity.mfa_key_versions;
  IF p_external_floor < latest
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions WHERE key_id = p_key_id)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.mfa_key_recoveries
      WHERE epoch = p_epoch AND completed_at IS NULL
    )
    OR (latest > 0 AND NOT EXISTS (
      SELECT 1 FROM ntc_identity.mfa_key_versions WHERE version = latest AND state = 'active'
    ))
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Recuperação MFA indisponível.';
  END IF;
  IF latest > 0 THEN
    UPDATE ntc_identity.mfa_key_versions SET state = 'decrypt_only' WHERE version = latest;
  END IF;
  INSERT INTO ntc_identity.mfa_key_versions(version, key_id, state)
  VALUES (p_external_floor + 1, p_key_id, 'active');
  UPDATE ntc_identity.mfa_key_recoveries SET
    completed_at = clock_timestamp(), external_floor = p_external_floor,
    new_version = p_external_floor + 1
  WHERE epoch = p_epoch;
  UPDATE ntc_identity.mfa_key_control SET
    recovery_blocked = false, last_recovery_floor = p_external_floor
  WHERE singleton;
  RETURN p_external_floor + 1;
END;
$function$;

-- Inventário local conservador: inclusive fatores revogados e reservas abandonadas.
-- Nenhuma contagem constitui autorização de destruição ou prova sobre backups.
CREATE FUNCTION ntc_identity.mfa_key_retention_inventory()
RETURNS TABLE (
  key_version integer, key_id uuid, state text, factor_refs bigint, reservation_refs bigint
)
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $function$
  SELECT k.version, k.key_id, k.state,
    (SELECT count(*) FROM ntc_identity.totp_factors f WHERE f.key_version = k.version),
    (SELECT count(*) FROM ntc_identity.mfa_enrollment_reservations r WHERE r.key_version = k.version)
  FROM ntc_identity.mfa_key_versions k
  ORDER BY k.version;
$function$;

CREATE OR REPLACE FUNCTION ntc_identity.rotate_mfa_key(p_expected integer, p_key_id uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  latest integer;
BEGIN
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked FOR UPDATE;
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

CREATE OR REPLACE FUNCTION ntc_identity.reserve_mfa_key_use(p_version integer, p_key_id uuid)
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  ordinal bigint;
BEGIN
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked FOR UPDATE;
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

CREATE OR REPLACE FUNCTION ntc_identity.reserve_mfa_enrollment(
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
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked FOR UPDATE;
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

CREATE OR REPLACE FUNCTION ntc_identity.publish_mfa_enrollment(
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
  PERFORM 1 FROM ntc_identity.mfa_key_control WHERE singleton AND NOT recovery_blocked FOR UPDATE;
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

REVOKE ALL ON ntc_identity.mfa_key_recoveries
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
  ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON FUNCTION ntc_identity.guard_mfa_key_recovery(),
  ntc_identity.begin_mfa_key_recovery(),
  ntc_identity.complete_mfa_key_recovery(bigint, integer, uuid),
  ntc_identity.mfa_key_retention_inventory()
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
  ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
COMMIT;
