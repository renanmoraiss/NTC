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

-- A migration é experimental, não migra fatores ou contas reais.
DO $empty$
BEGIN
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
$empty$;

CREATE TABLE ntc_identity.totp_factors (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES ntc_identity.accounts(id),
  enrollment_version bigint NOT NULL CHECK (enrollment_version >= 1),
  key_version integer NOT NULL CHECK (key_version >= 1),
  nonce bytea NOT NULL CHECK (octet_length(nonce) = 12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) = 20),
  auth_tag bytea NOT NULL CHECK (octet_length(auth_tag) = 16),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  activated_at timestamptz,
  revoked_at timestamptz,
  last_accepted_timestep bigint CHECK (last_accepted_timestep >= 0),
  UNIQUE (key_version, nonce),
  CHECK (expires_at = created_at + interval '10 minutes'),
  CHECK (activated_at IS NULL OR (activated_at >= created_at AND activated_at < expires_at)),
  CHECK (revoked_at IS NULL OR revoked_at >= coalesce(activated_at, created_at)),
  CHECK ((activated_at IS NULL) = (last_accepted_timestep IS NULL)),
  CHECK (
    (state = 'pending' AND activated_at IS NULL AND revoked_at IS NULL)
    OR (state = 'active' AND activated_at IS NOT NULL AND revoked_at IS NULL)
    OR (state = 'revoked' AND revoked_at IS NOT NULL)
  )
);

-- Expirados continuam ocupando o slot até revogação explícita.
CREATE UNIQUE INDEX totp_one_live_factor ON ntc_identity.totp_factors(account_id)
WHERE state IN ('pending', 'active');

CREATE FUNCTION ntc_identity.guard_totp_factor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fator MFA imutável.';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id
    OR NEW.enrollment_version IS DISTINCT FROM OLD.enrollment_version
    OR NEW.key_version IS DISTINCT FROM OLD.key_version
    OR NEW.nonce IS DISTINCT FROM OLD.nonce
    OR NEW.ciphertext IS DISTINCT FROM OLD.ciphertext
    OR NEW.auth_tag IS DISTINCT FROM OLD.auth_tag
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR (OLD.activated_at IS NOT NULL AND NEW.activated_at IS DISTINCT FROM OLD.activated_at)
    OR (OLD.last_accepted_timestep IS NOT NULL AND (
      NEW.last_accepted_timestep IS NULL OR NEW.last_accepted_timestep < OLD.last_accepted_timestep
    ))
    OR OLD.state = 'revoked'
    OR (OLD.state = 'active' AND NEW.state = 'pending')
    OR (NEW.state = 'revoked' AND (
      NEW.activated_at IS DISTINCT FROM OLD.activated_at
      OR NEW.last_accepted_timestep IS DISTINCT FROM OLD.last_accepted_timestep
    ))
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fator MFA imutável.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER totp_factor_guard
BEFORE UPDATE OR DELETE ON ntc_identity.totp_factors
FOR EACH ROW EXECUTE FUNCTION ntc_identity.guard_totp_factor();

CREATE TRIGGER totp_factors_no_truncate
BEFORE TRUNCATE ON ntc_identity.totp_factors
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();

-- Todas as operações seguem a ordem conta -> fator. UUID e versão não provam identidade.
CREATE FUNCTION ntc_identity.require_totp_account(p_account uuid, p_version bigint)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  PERFORM 1 FROM ntc_identity.accounts
  WHERE id = p_account AND status = 'active' AND security_version = p_version
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fator MFA indisponível.';
  END IF;
END;
$function$;

CREATE FUNCTION ntc_identity.enroll_totp(
  p_account uuid, p_version bigint, p_factor uuid, p_key_version integer,
  p_nonce bytea, p_ciphertext bytea, p_auth_tag bytea
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  started timestamptz;
BEGIN
  PERFORM ntc_identity.require_totp_account(p_account, p_version);
  started := clock_timestamp();
  INSERT INTO ntc_identity.totp_factors (
    id, account_id, enrollment_version, key_version, nonce, ciphertext, auth_tag,
    created_at, expires_at
  ) VALUES (
    p_factor, p_account, p_version, p_key_version, p_nonce, p_ciphertext, p_auth_tag,
    started, started + interval '10 minutes'
  );
  RETURN p_factor;
END;
$function$;

-- Primitiva interna: o chamador confiável já verificou o código criptograficamente.
-- Não verifica HMAC, não consome desafio e não concede sessão nesta etapa.
CREATE FUNCTION ntc_identity.accept_totp_step(
  p_account uuid, p_version bigint, p_factor uuid, p_step bigint, p_activate boolean
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  factor ntc_identity.totp_factors%ROWTYPE;
  checked_at timestamptz;
  current_step bigint;
BEGIN
  PERFORM ntc_identity.require_totp_account(p_account, p_version);
  SELECT * INTO factor FROM ntc_identity.totp_factors
  WHERE id = p_factor AND account_id = p_account FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fator MFA indisponível.';
  END IF;
  checked_at := clock_timestamp();
  current_step := floor(extract(epoch FROM checked_at) / 30)::bigint;
  IF p_step IS NULL OR p_step < 0 OR p_activate IS NULL
    OR p_step < current_step - 1 OR p_step > current_step + 1
    OR (factor.last_accepted_timestep IS NOT NULL AND p_step <= factor.last_accepted_timestep)
    OR (p_activate AND (factor.state <> 'pending' OR factor.expires_at <= checked_at
      OR factor.enrollment_version <> p_version))
    OR (NOT p_activate AND factor.state <> 'active')
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fator MFA indisponível.';
  END IF;
  UPDATE ntc_identity.totp_factors SET
    state = 'active',
    activated_at = coalesce(activated_at, checked_at),
    last_accepted_timestep = p_step
  WHERE id = p_factor;
END;
$function$;

CREATE FUNCTION ntc_identity.revoke_totp(p_account uuid, p_version bigint, p_factor uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  PERFORM ntc_identity.require_totp_account(p_account, p_version);
  UPDATE ntc_identity.totp_factors SET state = 'revoked', revoked_at = clock_timestamp()
  WHERE id = p_factor AND account_id = p_account AND state IN ('pending', 'active');
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fator MFA indisponível.';
  END IF;
END;
$function$;

REVOKE ALL ON ntc_identity.totp_factors FROM PUBLIC,
  ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
REVOKE ALL ON FUNCTION ntc_identity.guard_totp_factor(),
  ntc_identity.require_totp_account(uuid, bigint),
  ntc_identity.enroll_totp(uuid, bigint, uuid, integer, bytea, bytea, bytea),
  ntc_identity.accept_totp_step(uuid, bigint, uuid, bigint, boolean),
  ntc_identity.revoke_totp(uuid, bigint, uuid)
FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;
COMMIT;
