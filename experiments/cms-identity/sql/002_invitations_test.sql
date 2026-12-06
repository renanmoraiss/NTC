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
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Esta etapa exige esquema experimental vazio.';
  END IF;
END;
$empty$;

DO $test$
DECLARE
  admin uuid;
  other_admin uuid;
  editor uuid;
  invited uuid;
  account_id uuid;
  invitation_id uuid;
  token_a text := repeat('01', 32);
  token_b text := repeat('02', 32);
  token_c text := repeat('03', 32);
  token_d text := repeat('04', 32);
  token_e text := repeat('05', 32);
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.invitations) THEN
    RAISE EXCEPTION 'Teste exige convites vazios.';
  END IF;

  admin := ntc_identity.bootstrap_admin('admin@ntc.example');
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('second@ntc.example', 'administrator', 'active') RETURNING id INTO other_admin;
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('editor@ntc.example', 'editor', 'active') RETURNING id INTO editor;

  BEGIN
    PERFORM ntc_identity.issue_invitation(editor, 1, 'denied@ntc.example', 'author', sha256(decode(token_a, 'hex')));
    RAISE EXCEPTION 'Editor emitiu convite.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.issue_invitation(admin, 2, 'denied@ntc.example', 'author', sha256(decode(token_a, 'hex')));
    RAISE EXCEPTION 'Versão obsoleta emitiu convite.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.issue_invitation(admin, 1, 'denied@ntc.example', 'administrator', sha256(decode(token_a, 'hex')));
    RAISE EXCEPTION 'Convite elevou privilégio.';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  RAISE NOTICE 'OK: emissão exige administrador ativo e versão atual; convite não concede administração';

  invitation_id := ntc_identity.issue_invitation(admin, 1, 'author@ntc.example', 'author', sha256(decode(token_a, 'hex')));
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts WHERE email = 'author@ntc.example')
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.invitations
      WHERE id = invitation_id AND verifier = sha256(decode(token_a, 'hex'))
        AND expires_at = issued_at + interval '24 hours'
    )
  THEN
    RAISE EXCEPTION 'Emissão inconsistente.';
  END IF;
  BEGIN
    PERFORM ntc_identity.issue_invitation(admin, 1, 'author@ntc.example', 'editor', sha256(decode(token_b, 'hex')));
    RAISE EXCEPTION 'Convite pendente duplicado.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.consume_invitation(repeat('ff', 32));
    RAISE EXCEPTION 'Token inexistente aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.consume_invitation('bad');
    RAISE EXCEPTION 'Token malformado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: emissão, unicidade de convite pendente e verificador';

  account_id := ntc_identity.consume_invitation(token_a);
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.accounts
    WHERE id = account_id AND email = 'author@ntc.example' AND role = 'author'
      AND status = 'active' AND security_version = 1
  ) OR NOT EXISTS (
    SELECT 1 FROM ntc_identity.invitations
    WHERE id = invitation_id AND consumed_account_id = account_id AND consumed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Consumo não persistiu conta e convite.';
  END IF;
  BEGIN
    PERFORM ntc_identity.consume_invitation(token_a);
    RAISE EXCEPTION 'Replay aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.revoke_invitation(admin, 1, invitation_id);
    RAISE EXCEPTION 'Convite consumido foi revogado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: consumo atômico, papel vinculado e replay recusado';

  invited := ntc_identity.issue_invitation(admin, 1, 'revoked@ntc.example', 'editor', sha256(decode(token_b, 'hex')));
  BEGIN
    PERFORM ntc_identity.revoke_invitation(editor, 1, invited);
    RAISE EXCEPTION 'Editor revogou convite.';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM ntc_identity.revoke_invitation(other_admin, 1, invited);
  BEGIN
    PERFORM ntc_identity.consume_invitation(token_b);
    RAISE EXCEPTION 'Convite revogado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  invited := ntc_identity.issue_invitation(admin, 1, 'revoked@ntc.example', 'editor', sha256(decode(token_c, 'hex')));
  -- Fixture de expiração no passado, sem esperar 24 horas.
  UPDATE ntc_identity.invitations SET issued_at = issued_at - interval '25 hours',
    expires_at = expires_at - interval '25 hours'
  WHERE id = invited;
  RAISE NOTICE 'OK: revogação e reemissão';
  BEGIN
    PERFORM ntc_identity.consume_invitation(token_c);
    RAISE EXCEPTION 'Convite expirado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts WHERE email = 'revoked@ntc.example') THEN
    RAISE EXCEPTION 'Falha de consumo deixou conta.';
  END IF;
  RAISE NOTICE 'OK: expiração e rollback da criação de conta';

  invited := ntc_identity.issue_invitation(admin, 1, 'stale@ntc.example', 'author', sha256(decode(token_d, 'hex')));
  UPDATE ntc_identity.accounts SET status = 'suspended' WHERE id = admin;
  BEGIN
    PERFORM ntc_identity.consume_invitation(token_d);
    RAISE EXCEPTION 'Convite de emissor suspenso aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE ntc_identity.accounts SET status = 'active' WHERE id = admin;
  BEGIN
    PERFORM ntc_identity.consume_invitation(token_d);
    RAISE EXCEPTION 'Convite antigo voltou a valer.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  invited := ntc_identity.issue_invitation(admin, 3, 'rollback@ntc.example', 'author', sha256(decode(token_e, 'hex')));
  BEGIN
    PERFORM ntc_identity.consume_invitation(token_e);
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Rollback sintético.';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts WHERE email = 'rollback@ntc.example')
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.invitations
      WHERE id = invited AND consumed_at IS NULL AND consumed_account_id IS NULL
    )
  THEN
    RAISE EXCEPTION 'Rollback não reverteu consumo.';
  END IF;
  PERFORM ntc_identity.consume_invitation(token_e);
  RAISE NOTICE 'OK: invalidação por versão do emissor e recuperação após rollback';

  IF (SELECT active_administrators FROM ntc_identity.control WHERE singleton) <> 2 THEN
    RAISE EXCEPTION 'Contador de administradores divergente.';
  END IF;
END;
$test$;
ROLLBACK;

DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Rollback deixou dados sintéticos.';
  END IF;
  RAISE NOTICE 'OK: esquema preservado, sem contas ou convites sintéticos';
END;
$verify$;
