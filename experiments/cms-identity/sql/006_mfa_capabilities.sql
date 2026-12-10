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
$guard$;

CREATE ROLE ntc_cms_mfa_issuer_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ntc_cms_mfa_verifier_poc NOLOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

SET LOCAL ROLE ntc_cms_identity_poc;

-- BEGIN MFA PREPARE FUNCTION
CREATE FUNCTION ntc_identity.prepare_mfa_verification(
  p_account uuid, p_version bigint, p_factor uuid, p_challenge uuid,
  p_purpose text, p_verifier bytea
)
RETURNS TABLE (
  key_version integer, nonce bytea, ciphertext bytea, auth_tag bytea, now_ms text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  factor ntc_identity.totp_factors%ROWTYPE;
  challenge ntc_identity.mfa_challenges%ROWTYPE;
  checked_at timestamptz;
BEGIN
  PERFORM ntc_identity.require_totp_account(p_account, p_version);
  SELECT f.* INTO factor FROM ntc_identity.totp_factors f
  WHERE f.id = p_factor AND f.account_id = p_account FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  SELECT c.* INTO challenge FROM ntc_identity.mfa_challenges c
  WHERE c.id = p_challenge AND c.account_id = p_account AND c.factor_id = p_factor
    AND c.security_version = p_version AND c.purpose = p_purpose AND c.verifier = p_verifier
  FOR UPDATE;
  checked_at := clock_timestamp();
  IF NOT FOUND OR challenge.consumed_at IS NOT NULL OR challenge.expires_at <= checked_at
    OR (p_purpose = 'enrollment' AND (factor.state <> 'pending'
      OR factor.expires_at <= checked_at OR factor.enrollment_version <> p_version))
    OR (p_purpose = 'authentication' AND factor.state <> 'active')
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Desafio MFA indisponível.';
  END IF;
  RETURN QUERY SELECT factor.key_version, factor.nonce, factor.ciphertext, factor.auth_tag,
    floor(extract(epoch FROM checked_at) * 1000)::text;
END;
$function$;
-- END MFA PREPARE FUNCTION

ALTER FUNCTION ntc_identity.issue_mfa_challenge(uuid, bigint, uuid, uuid, text, bytea)
  SECURITY DEFINER SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION ntc_identity.consume_mfa_challenge(uuid, bigint, uuid, uuid, text, bytea, bigint)
  SECURITY DEFINER SET search_path = pg_catalog, pg_temp;

REVOKE ALL ON SCHEMA ntc_identity FROM ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON ALL TABLES IN SCHEMA ntc_identity FROM ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA ntc_identity FROM ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ntc_identity FROM ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
REVOKE ALL ON FUNCTION ntc_identity.prepare_mfa_verification(uuid, bigint, uuid, uuid, text, bytea)
  FROM PUBLIC, ntc_cms_identity_issuer_poc, ntc_cms_identity_consumer_poc;

GRANT USAGE ON SCHEMA ntc_identity TO ntc_cms_mfa_issuer_poc, ntc_cms_mfa_verifier_poc;
GRANT EXECUTE ON FUNCTION ntc_identity.issue_mfa_challenge(uuid, bigint, uuid, uuid, text, bytea)
  TO ntc_cms_mfa_issuer_poc;
GRANT EXECUTE ON FUNCTION ntc_identity.prepare_mfa_verification(uuid, bigint, uuid, uuid, text, bytea),
  ntc_identity.consume_mfa_challenge(uuid, bigint, uuid, uuid, text, bytea, bigint)
  TO ntc_cms_mfa_verifier_poc;
RESET ROLE;

DO $verify$
DECLARE
  capability name;
  proc record;
  relation record;
  allowed boolean;
BEGIN
  FOR capability IN SELECT unnest(ARRAY[
    'ntc_cms_mfa_issuer_poc', 'ntc_cms_mfa_verifier_poc',
    'ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc'
  ]::name[]) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = capability
        AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper
        AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
    ) OR EXISTS (
      SELECT 1 FROM pg_auth_members
      WHERE roleid = capability::regrole OR member = capability::regrole
    ) OR has_database_privilege(capability, current_database(), 'CONNECT,CREATE,TEMP')
      OR NOT has_schema_privilege(capability, 'ntc_identity', 'USAGE')
      OR has_schema_privilege(capability, 'ntc_identity', 'CREATE')
    THEN
      RAISE EXCEPTION 'Privilégios inesperados em capacidade MFA.';
    END IF;
    -- A ordem das condições AND não é garantida pelo planejador.
    -- A seleção dos objetos e a chamada da função ACL ocorrem em etapas distintas.
    FOR relation IN
      SELECT c.oid, c.relkind
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'ntc_identity' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    LOOP
      IF relation.relkind = 'S' THEN
        IF has_sequence_privilege(capability, relation.oid, 'USAGE,SELECT,UPDATE') THEN
          RAISE EXCEPTION 'Privilégio inesperado em sequência MFA.';
        END IF;
      ELSE
        IF has_table_privilege(capability, relation.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
          OR has_any_column_privilege(capability, relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
        THEN
          RAISE EXCEPTION 'Privilégio inesperado em tabela MFA.';
        END IF;
      END IF;
    END LOOP;
    FOR proc IN
      SELECT p.oid, p.proname, p.proowner, p.prosecdef, p.proconfig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'ntc_identity'
    LOOP
      allowed :=
        (capability = 'ntc_cms_mfa_issuer_poc' AND proc.oid =
          'ntc_identity.issue_mfa_challenge(uuid,bigint,uuid,uuid,text,bytea)'::regprocedure)
        OR (capability = 'ntc_cms_mfa_verifier_poc' AND proc.oid IN (
          'ntc_identity.prepare_mfa_verification(uuid,bigint,uuid,uuid,text,bytea)'::regprocedure,
          'ntc_identity.consume_mfa_challenge(uuid,bigint,uuid,uuid,text,bytea,bigint)'::regprocedure
        ))
        OR (capability = 'ntc_cms_identity_issuer_poc' AND proc.oid IN (
          'ntc_identity.issue_invitation(uuid,bigint,text,text,bytea)'::regprocedure,
          'ntc_identity.revoke_invitation(uuid,bigint,uuid)'::regprocedure
        ))
        OR (capability = 'ntc_cms_identity_consumer_poc' AND proc.oid =
          'ntc_identity.consume_invitation(text)'::regprocedure);
      IF proc.proowner <> 'ntc_cms_identity_poc'::regrole
        OR has_function_privilege(capability, proc.oid, 'EXECUTE') IS DISTINCT FROM allowed
        OR has_function_privilege(capability, proc.oid, 'EXECUTE WITH GRANT OPTION')
        OR (allowed AND (NOT proc.prosecdef
          OR NOT coalesce(proc.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'], false)))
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
  RAISE NOTICE 'OK: matriz de quatro capacidades sem acesso direto';
END;
$verify$;
COMMIT;
