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

DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$empty$;

-- FK composta impede vincular desafio a fator de outra conta.
CREATE UNIQUE INDEX totp_factor_account_key ON ntc_identity.totp_factors(id, account_id);
CREATE TABLE ntc_identity.mfa_challenges (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL,
  factor_id uuid NOT NULL,
  security_version bigint NOT NULL CHECK (security_version >= 1),
  purpose text NOT NULL CHECK (purpose IN ('enrollment', 'authentication')),
  verifier bytea NOT NULL UNIQUE CHECK (octet_length(verifier) = 32),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  FOREIGN KEY (factor_id, account_id) REFERENCES ntc_identity.totp_factors(id, account_id),
  CHECK (expires_at = created_at + interval '5 minutes'),
  CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at < expires_at))
);

CREATE FUNCTION ntc_identity.guard_mfa_challenge()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA imutável.';
  END IF;
  IF OLD.consumed_at IS NOT NULL OR NEW.consumed_at IS NULL
    OR NEW.id IS DISTINCT FROM OLD.id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id
    OR NEW.factor_id IS DISTINCT FROM OLD.factor_id
    OR NEW.security_version IS DISTINCT FROM OLD.security_version
    OR NEW.purpose IS DISTINCT FROM OLD.purpose
    OR NEW.verifier IS DISTINCT FROM OLD.verifier
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA imutável.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER mfa_challenge_guard
BEFORE UPDATE OR DELETE ON ntc_identity.mfa_challenges
FOR EACH ROW EXECUTE FUNCTION ntc_identity.guard_mfa_challenge();
CREATE TRIGGER mfa_challenges_no_truncate
BEFORE TRUNCATE ON ntc_identity.mfa_challenges
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();

-- Ordem de locks: conta -> fator -> desafio.
-- Somente chamador confiável, que já autorizou a etapa anterior ao MFA.
CREATE FUNCTION ntc_identity.issue_mfa_challenge(
  p_account uuid, p_version bigint, p_factor uuid, p_challenge uuid,
  p_purpose text, p_verifier bytea
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  factor ntc_identity.totp_factors%ROWTYPE;
  started timestamptz;
BEGIN
  PERFORM ntc_identity.require_totp_account(p_account, p_version);
  SELECT * INTO factor FROM ntc_identity.totp_factors
  WHERE id = p_factor AND account_id = p_account FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  started := clock_timestamp();
  IF p_purpose IS NULL OR p_purpose NOT IN ('enrollment', 'authentication')
    OR p_verifier IS NULL OR octet_length(p_verifier) <> 32
    OR (p_purpose = 'enrollment' AND (factor.state <> 'pending'
      OR factor.expires_at <= started OR factor.enrollment_version <> p_version))
    OR (p_purpose = 'authentication' AND factor.state <> 'active')
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  INSERT INTO ntc_identity.mfa_challenges (
    id, account_id, factor_id, security_version, purpose, verifier, created_at, expires_at
  ) VALUES (
    p_challenge, p_account, p_factor, p_version, p_purpose, p_verifier,
    started, started + interval '5 minutes'
  );
  RETURN p_challenge;
END;
$function$;

-- p_step vem exclusivamente do verificador criptográfico confiável.
-- O sucesso NÃO concede sessão ou autorização de runtime.
CREATE FUNCTION ntc_identity.consume_mfa_challenge(
  p_account uuid, p_version bigint, p_factor uuid, p_challenge uuid,
  p_purpose text, p_verifier bytea, p_step bigint
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  challenge ntc_identity.mfa_challenges%ROWTYPE;
  checked_at timestamptz;
BEGIN
  PERFORM ntc_identity.require_totp_account(p_account, p_version);
  PERFORM 1 FROM ntc_identity.totp_factors
  WHERE id = p_factor AND account_id = p_account FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  SELECT * INTO challenge FROM ntc_identity.mfa_challenges
  WHERE id = p_challenge AND account_id = p_account AND factor_id = p_factor
    AND security_version = p_version AND purpose = p_purpose AND verifier = p_verifier
  FOR UPDATE;
  IF NOT FOUND OR challenge.consumed_at IS NOT NULL
    OR challenge.expires_at <= clock_timestamp()
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  PERFORM ntc_identity.accept_totp_step(p_account, p_version, p_factor, p_step,
    p_purpose = 'enrollment');
  checked_at := clock_timestamp();
  IF challenge.expires_at <= checked_at THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  UPDATE ntc_identity.mfa_challenges SET consumed_at = checked_at WHERE id = p_challenge;
END;
$function$;

REVOKE ALL ON ntc_identity.mfa_challenges FROM PUBLIC,
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
REVOKE ALL ON FUNCTION ntc_identity.guard_mfa_challenge(),
  ntc_identity.issue_mfa_challenge(uuid, bigint, uuid, uuid, text, bytea),
  ntc_identity.consume_mfa_challenge(uuid, bigint, uuid, uuid, text, bytea, bigint)
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
COMMIT;
