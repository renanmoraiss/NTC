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

SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_poc;
-- Sequência descartável: confirma a recusa real mesmo se o schema ganhar sequências.
CREATE SEQUENCE ntc_identity.mfa_acl_test_sequence;
SELECT set_config('ntc_test.account', ntc_identity.bootstrap_admin('mfa@ntc.example')::text, true);
SELECT set_config('ntc_test.factor', gen_random_uuid()::text, true);
SELECT set_config('ntc_test.challenge', gen_random_uuid()::text, true);
SELECT ntc_identity.enroll_totp(
  current_setting('ntc_test.account')::uuid, 1, current_setting('ntc_test.factor')::uuid,
  1, decode(repeat('01', 12), 'hex'), decode(repeat('02', 20), 'hex'), decode(repeat('03', 16), 'hex')
);

SET LOCAL SESSION AUTHORIZATION ntc_cms_mfa_issuer_poc;
DO $issuer$
DECLARE
  denied text;
  account_id uuid := current_setting('ntc_test.account')::uuid;
  factor_id uuid := current_setting('ntc_test.factor')::uuid;
  challenge_id uuid := current_setting('ntc_test.challenge')::uuid;
BEGIN
  FOREACH denied IN ARRAY ARRAY[
    'SELECT * FROM ntc_identity.accounts',
    'SELECT * FROM ntc_identity.totp_factors',
    'SELECT * FROM ntc_identity.mfa_challenges',
    'SELECT nextval(''ntc_identity.mfa_acl_test_sequence'')',
    'UPDATE ntc_identity.totp_factors SET state = ''active''',
    'DELETE FROM ntc_identity.mfa_challenges',
    'CREATE TABLE ntc_identity.bypass(id int)',
    'SELECT ntc_identity.prepare_mfa_verification(NULL,1,NULL,NULL,''enrollment'',NULL)',
    'SELECT ntc_identity.consume_mfa_challenge(NULL,1,NULL,NULL,''enrollment'',NULL,1)',
    'SELECT ntc_identity.issue_invitation(NULL,1,''x@ntc.example'',''author'',NULL)'
  ] LOOP
    BEGIN
      EXECUTE denied;
      RAISE EXCEPTION 'Operação proibida aceita: %', denied;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'OK: emissor sem leitura, escrita, DDL ou verificação';
  PERFORM ntc_identity.issue_mfa_challenge(account_id, 1, factor_id, challenge_id,
    'enrollment', decode(repeat('04', 32), 'hex'));
  BEGIN
    PERFORM ntc_identity.issue_mfa_challenge(account_id, 2, factor_id, gen_random_uuid(),
      'enrollment', decode(repeat('05', 32), 'hex'));
    RAISE EXCEPTION 'Versão obsoleta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: emissão autorizada e versão revalidada';
END;
$issuer$;

SET LOCAL SESSION AUTHORIZATION ntc_cms_mfa_verifier_poc;
DO $verifier$
DECLARE
  denied text;
  account_id uuid := current_setting('ntc_test.account')::uuid;
  factor_id uuid := current_setting('ntc_test.factor')::uuid;
  challenge_id uuid := current_setting('ntc_test.challenge')::uuid;
  proof record;
BEGIN
  FOREACH denied IN ARRAY ARRAY[
    'SELECT * FROM ntc_identity.accounts',
    'SELECT * FROM ntc_identity.totp_factors',
    'SELECT * FROM ntc_identity.mfa_challenges',
    'SELECT nextval(''ntc_identity.mfa_acl_test_sequence'')',
    'UPDATE ntc_identity.mfa_challenges SET consumed_at = clock_timestamp()',
    'TRUNCATE ntc_identity.totp_factors',
    'CREATE TABLE ntc_identity.bypass(id int)',
    'SELECT ntc_identity.require_totp_account(NULL,1)',
    'SELECT ntc_identity.accept_totp_step(NULL,1,NULL,1,true)',
    'SELECT ntc_identity.enroll_totp(NULL,1,NULL,1,NULL,NULL,NULL)',
    'SELECT ntc_identity.revoke_totp(NULL,1,NULL)',
    'SELECT ntc_identity.issue_mfa_challenge(NULL,1,NULL,NULL,''enrollment'',NULL)',
    'SELECT ntc_identity.consume_invitation(repeat(''01'',32))'
  ] LOOP
    BEGIN
      EXECUTE denied;
      RAISE EXCEPTION 'Operação proibida aceita: %', denied;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'OK: verificador sem acesso direto, emissão ou primitivas internas';
  BEGIN
    PERFORM ntc_identity.prepare_mfa_verification(account_id, 1, factor_id, challenge_id,
      'enrollment', decode(repeat('05', 32), 'hex'));
    RAISE EXCEPTION 'Verificador incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.prepare_mfa_verification(account_id, 1, factor_id, challenge_id,
      'authentication', decode(repeat('04', 32), 'hex'));
    RAISE EXCEPTION 'Propósito incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  SELECT * INTO STRICT proof FROM ntc_identity.prepare_mfa_verification(
    account_id, 1, factor_id, challenge_id, 'enrollment', decode(repeat('04', 32), 'hex'));
  IF proof.key_version <> 1 OR proof.nonce <> decode(repeat('01', 12), 'hex')
    OR proof.ciphertext <> decode(repeat('02', 20), 'hex')
    OR proof.auth_tag <> decode(repeat('03', 16), 'hex') OR proof.now_ms IS NULL
  THEN
    RAISE EXCEPTION 'Envelope divergente.';
  END IF;
  RAISE NOTICE 'OK: envelope liberado apenas mediante vínculo correto';
  -- Fixture SQL testa ACL e consumo, não prova HMAC; esta é testada no Node.
  PERFORM ntc_identity.consume_mfa_challenge(account_id, 1, factor_id, challenge_id,
    'enrollment', decode(repeat('04', 32), 'hex'), proof.now_ms::bigint / 30000);
  BEGIN
    PERFORM ntc_identity.prepare_mfa_verification(account_id, 1, factor_id, challenge_id,
      'enrollment', decode(repeat('04', 32), 'hex'));
    RAISE EXCEPTION 'Replay aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: consumo autorizado e replay recusado';
END;
$verifier$;

SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_issuer_poc;
DO $legacy_issuer$
BEGIN
  BEGIN
    PERFORM ntc_identity.issue_mfa_challenge(NULL,1,NULL,NULL,'enrollment',NULL);
    RAISE EXCEPTION 'Emissor de convites obteve capacidade MFA.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$legacy_issuer$;
SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_consumer_poc;
DO $legacy_consumer$
BEGIN
  BEGIN
    PERFORM ntc_identity.prepare_mfa_verification(NULL,1,NULL,NULL,'enrollment',NULL);
    RAISE EXCEPTION 'Consumidor de convites obteve capacidade MFA.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$legacy_consumer$;
SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_poc;
DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.mfa_challenges c JOIN ntc_identity.totp_factors f
      ON f.id = c.factor_id AND f.account_id = c.account_id
    WHERE c.id = current_setting('ntc_test.challenge')::uuid AND c.consumed_at IS NOT NULL
      AND f.state = 'active' AND f.last_accepted_timestep IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Consumo não persistido na transação.';
  END IF;
  RAISE NOTICE 'OK: isolamento de convites e estado transacional consistente';
END;
$verify$;
ROLLBACK;

DO $empty$
BEGIN
  IF current_user <> 'postgres' OR session_user <> 'postgres'
    OR to_regclass('ntc_identity.mfa_acl_test_sequence') IS NOT NULL
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Rollback não preservou o ambiente.';
  END IF;
  RAISE NOTICE 'OK: rollback integral das fixtures MFA';
END;
$empty$;
