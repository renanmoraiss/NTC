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

-- BEGIN MFA KEYED PREPARE FUNCTION
CREATE FUNCTION ntc_identity.prepare_mfa_verification_keyed(
  p_account uuid, p_version bigint, p_factor uuid, p_challenge uuid,
  p_purpose text, p_verifier bytea
)
RETURNS TABLE (
  key_version integer, key_id uuid, nonce bytea, ciphertext bytea, auth_tag bytea, now_ms text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  RETURN QUERY
  SELECT prepared.key_version, k.key_id, prepared.nonce, prepared.ciphertext,
    prepared.auth_tag, prepared.now_ms
  FROM ntc_identity.prepare_mfa_verification(
    p_account, p_version, p_factor, p_challenge, p_purpose, p_verifier
  ) AS prepared
  JOIN ntc_identity.mfa_key_versions k ON k.version = prepared.key_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
END;
$function$;
-- END MFA KEYED PREPARE FUNCTION

REVOKE ALL ON FUNCTION ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)
  FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc,
    ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON FUNCTION ntc_identity.prepare_mfa_verification(uuid,bigint,uuid,uuid,text,bytea)
  FROM ntc_cms_mfa_verifier_poc;
GRANT EXECUTE ON FUNCTION ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)
  TO ntc_cms_mfa_verifier_poc;
COMMIT;
