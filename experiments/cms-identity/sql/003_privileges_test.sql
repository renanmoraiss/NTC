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
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$guard$;

-- A sessão autenticada continua sendo do operador postgres. Esta troca simula
-- os privilégios efetivos e o session_user; não equivale a login de runtime.
SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_poc;
SELECT set_config('ntc_test.admin', ntc_identity.bootstrap_admin('admin@ntc.example')::text, true);
WITH fixture AS (
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('editor@ntc.example', 'editor', 'active') RETURNING id
)
SELECT set_config('ntc_test.editor', id::text, true) FROM fixture;

SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_issuer_poc;
DO $issuer$
DECLARE
  denied text;
  admin uuid := current_setting('ntc_test.admin')::uuid;
  editor uuid := current_setting('ntc_test.editor')::uuid;
  invite_id uuid;
BEGIN
  IF current_user <> 'ntc_cms_identity_issuer_poc' OR session_user <> current_user THEN
    RAISE EXCEPTION 'Identidade efetiva incorreta.';
  END IF;
  FOREACH denied IN ARRAY ARRAY[
    'SELECT * FROM ntc_identity.accounts',
    'SELECT verifier FROM ntc_identity.invitations',
    'SELECT * FROM ntc_identity.control',
    'INSERT INTO ntc_identity.accounts(email,role,status) VALUES (''bypass@ntc.example'',''administrator'',''active'')',
    'UPDATE ntc_identity.accounts SET role = ''administrator''',
    'UPDATE ntc_identity.control SET active_administrators = 999',
    'UPDATE ntc_identity.invitations SET consumed_at = NULL',
    'DELETE FROM ntc_identity.invitations',
    'TRUNCATE ntc_identity.accounts',
    'ALTER TABLE ntc_identity.accounts DISABLE TRIGGER ALL',
    'CREATE TABLE ntc_identity.bypass(id int)',
    'SELECT ntc_identity.bootstrap_admin(''bypass@ntc.example'')',
    'SELECT ntc_identity.require_invitation_admin(NULL, 1)',
    'SELECT ntc_identity.consume_invitation(repeat(''01'', 32))'
  ] LOOP
    BEGIN
      EXECUTE denied;
      RAISE EXCEPTION 'Operação proibida foi aceita: %', denied;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'OK: emissor sem leitura, escrita, DDL, bootstrap ou consumo';

  BEGIN
    PERFORM ntc_identity.issue_invitation(editor, 1, 'denied@ntc.example', 'author', sha256(decode(repeat('01', 32), 'hex')));
    RAISE EXCEPTION 'Editor emitiu convite.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.issue_invitation(admin, 2, 'denied@ntc.example', 'author', sha256(decode(repeat('01', 32), 'hex')));
    RAISE EXCEPTION 'Versão obsoleta aceita.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.issue_invitation(admin, 1, 'denied@ntc.example', 'administrator', sha256(decode(repeat('01', 32), 'hex')));
    RAISE EXCEPTION 'Convite administrativo aceito.';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM ntc_identity.issue_invitation(admin, 1, 'author@ntc.example', 'author', sha256(decode(repeat('01', 32), 'hex')));
  invite_id := ntc_identity.issue_invitation(admin, 1, 'revoked@ntc.example', 'editor', sha256(decode(repeat('02', 32), 'hex')));
  PERFORM ntc_identity.revoke_invitation(admin, 1, invite_id);
  RAISE NOTICE 'OK: emissão e revogação autorizadas, ator e papel revalidados';
END;
$issuer$;

SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_consumer_poc;
DO $consumer$
DECLARE
  denied text;
  account_id uuid;
BEGIN
  IF current_user <> 'ntc_cms_identity_consumer_poc' OR session_user <> current_user THEN
    RAISE EXCEPTION 'Identidade efetiva incorreta.';
  END IF;
  FOREACH denied IN ARRAY ARRAY[
    'SELECT * FROM ntc_identity.accounts',
    'SELECT verifier FROM ntc_identity.invitations',
    'SELECT * FROM ntc_identity.control',
    'INSERT INTO ntc_identity.accounts(email,role,status) VALUES (''bypass@ntc.example'',''administrator'',''active'')',
    'UPDATE ntc_identity.accounts SET role = ''administrator''',
    'UPDATE ntc_identity.control SET active_administrators = 999',
    'UPDATE ntc_identity.invitations SET revoked_at = NULL',
    'DELETE FROM ntc_identity.invitations',
    'TRUNCATE ntc_identity.accounts',
    'ALTER TABLE ntc_identity.accounts DISABLE TRIGGER ALL',
    'CREATE TABLE ntc_identity.bypass(id int)',
    'SELECT ntc_identity.bootstrap_admin(''bypass@ntc.example'')',
    'SELECT ntc_identity.require_invitation_admin(NULL, 1)',
    'SELECT ntc_identity.issue_invitation(NULL, 1, ''x@ntc.example'', ''author'', NULL)',
    'SELECT ntc_identity.revoke_invitation(NULL, 1, NULL)'
  ] LOOP
    BEGIN
      EXECUTE denied;
      RAISE EXCEPTION 'Operação proibida foi aceita: %', denied;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'OK: consumidor sem acesso direto, DDL, bootstrap, emissão ou revogação';

  BEGIN
    PERFORM ntc_identity.consume_invitation(repeat('02', 32));
    RAISE EXCEPTION 'Convite revogado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  account_id := ntc_identity.consume_invitation(repeat('01', 32));
  PERFORM set_config('ntc_test.consumed', account_id::text, true);
  BEGIN
    PERFORM ntc_identity.consume_invitation(repeat('01', 32));
    RAISE EXCEPTION 'Replay aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: consumo permitido somente por token válido e de uso único';
END;
$consumer$;

SET LOCAL SESSION AUTHORIZATION ntc_cms_identity_poc;
DO $verify$
BEGIN
  IF (SELECT count(*) FROM ntc_identity.accounts) <> 3
    OR (SELECT active_administrators FROM ntc_identity.control WHERE singleton) <> 1
    OR (SELECT count(*) FROM ntc_identity.invitations) <> 2
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.accounts a JOIN ntc_identity.invitations i
        ON a.id = i.consumed_account_id
      WHERE a.id = current_setting('ntc_test.consumed')::uuid
        AND a.email = 'author@ntc.example' AND a.role = 'author'
        AND a.status = 'active' AND a.security_version = 1 AND i.consumed_at IS NOT NULL
    )
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.invitations
      WHERE email = 'revoked@ntc.example' AND revoked_at IS NOT NULL AND consumed_at IS NULL
    )
  THEN
    RAISE EXCEPTION 'Estado final divergente.';
  END IF;
  RAISE NOTICE 'OK: estado persistido consistente';
END;
$verify$;

ROLLBACK;

DO $empty$
BEGIN
  IF current_user <> 'postgres' OR session_user <> 'postgres'
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Rollback não preservou o ambiente.';
  END IF;
  RAISE NOTICE 'OK: rollback integral, sem contas ou convites sintéticos';
END;
$empty$;
