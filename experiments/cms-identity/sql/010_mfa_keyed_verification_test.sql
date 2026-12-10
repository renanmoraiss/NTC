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

DO $test$
DECLARE
  account_id uuid;
  factor uuid := gen_random_uuid();
  challenge uuid := gen_random_uuid();
  legacy_factor uuid := gen_random_uuid();
  legacy_challenge uuid := gen_random_uuid();
  key1 uuid := gen_random_uuid();
  key2 uuid := gen_random_uuid();
  verifier bytea := decode(repeat('04', 32), 'hex');
  n bytea := decode(repeat('01', 12), 'hex');
  c bytea := decode(repeat('02', 20), 'hex');
  t bytea := decode(repeat('03', 16), 'hex');
  result record;
  capability name;
BEGIN
  account_id := ntc_identity.bootstrap_admin('keyed-verification@ntc.example');
  PERFORM ntc_identity.rotate_mfa_key(0, key1);
  PERFORM ntc_identity.enroll_totp(account_id, 1, factor, 1, n, c, t);
  PERFORM ntc_identity.issue_mfa_challenge(account_id, 1, factor, challenge, 'enrollment', verifier);
  SELECT * INTO STRICT result FROM ntc_identity.prepare_mfa_verification_keyed(
    account_id, 1, factor, challenge, 'enrollment', verifier
  );
  IF result.key_version <> 1 OR result.key_id IS DISTINCT FROM key1
    OR result.nonce IS DISTINCT FROM n OR result.ciphertext IS DISTINCT FROM c
    OR result.auth_tag IS DISTINCT FROM t OR result.now_ms !~ '^[0-9]+$'
  THEN RAISE EXCEPTION 'Identidade ou envelope divergente.'; END IF;
  RAISE NOTICE 'OK: versão e identidade opaca vinculadas ao envelope';

  PERFORM ntc_identity.rotate_mfa_key(1, key2);
  SELECT * INTO STRICT result FROM ntc_identity.prepare_mfa_verification_keyed(
    account_id, 1, factor, challenge, 'enrollment', verifier
  );
  IF result.key_id IS DISTINCT FROM key1 OR result.key_version <> 1 THEN
    RAISE EXCEPTION 'Versão histórica incorreta.';
  END IF;
  BEGIN
    PERFORM ntc_identity.prepare_mfa_verification_keyed(
      account_id, 1, factor, challenge, 'enrollment', decode(repeat('05', 32), 'hex')
    );
    RAISE EXCEPTION 'Desafio incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: versão histórica e vínculo do desafio preservados';

  -- Um fator legado sem registro de chave não recebe autorização de decifragem.
  PERFORM ntc_identity.revoke_totp(account_id, 1, factor);
  PERFORM ntc_identity.enroll_totp(account_id, 1, legacy_factor, 99, n, c, t);
  PERFORM ntc_identity.issue_mfa_challenge(account_id, 1, legacy_factor, legacy_challenge,
    'enrollment', decode(repeat('06', 32), 'hex'));
  BEGIN
    PERFORM ntc_identity.prepare_mfa_verification_keyed(account_id, 1, legacy_factor,
      legacy_challenge, 'enrollment', decode(repeat('06', 32), 'hex'));
    RAISE EXCEPTION 'Chave ausente aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: fator sem identidade registrada recusado';

  IF has_function_privilege('ntc_cms_mfa_verifier_poc',
    'ntc_identity.prepare_mfa_verification(uuid,bigint,uuid,uuid,text,bytea)', 'EXECUTE')
    OR NOT has_function_privilege('ntc_cms_mfa_verifier_poc',
      'ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)', 'EXECUTE')
    OR has_function_privilege('ntc_cms_mfa_verifier_poc',
      'ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)',
      'EXECUTE WITH GRANT OPTION')
  THEN RAISE EXCEPTION 'ACL do verificador incorreta.'; END IF;
  FOREACH capability IN ARRAY ARRAY[
    'ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc', 'ntc_cms_mfa_issuer_poc'
  ]::name[] LOOP
    IF has_function_privilege(capability,
      'ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)', 'EXECUTE')
    THEN RAISE EXCEPTION 'Capacidade cruzada indevida.'; END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid =
      'ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)'::regprocedure
      AND prosecdef AND proowner = current_user::regrole
      AND proconfig @> ARRAY['search_path=pg_catalog, pg_temp']
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.oid =
      'ntc_identity.prepare_mfa_verification_keyed(uuid,bigint,uuid,uuid,text,bytea)'::regprocedure
      AND a.grantee = 0
  ) THEN RAISE EXCEPTION 'Fronteira de função incorreta.'; END IF;
  RAISE NOTICE 'OK: capacidade nova exclusiva e função legada revogada';
END;
$test$;
ROLLBACK;
