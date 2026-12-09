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
  admin uuid;
  editor uuid;
  factor uuid := gen_random_uuid();
  next_factor uuid := gen_random_uuid();
  expired uuid := gen_random_uuid();
  nonce bytea := decode(repeat('01', 12), 'hex');
  cipher bytea := decode(repeat('02', 20), 'hex');
  tag bytea := decode(repeat('03', 16), 'hex');
  step bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Teste exige esquema experimental vazio.';
  END IF;
  admin := ntc_identity.bootstrap_admin('mfa-admin@ntc.example');
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('mfa-editor@ntc.example', 'editor', 'active') RETURNING id INTO editor;

  PERFORM ntc_identity.enroll_totp(admin, 1, factor, 1, nonce, cipher, tag);
  BEGIN
    PERFORM ntc_identity.enroll_totp(admin, 1, next_factor, 1, decode(repeat('04', 12), 'hex'), cipher, tag);
    RAISE EXCEPTION 'Segundo fator vivo aceito.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.enroll_totp(editor, 1, next_factor, 1, nonce, cipher, tag);
    RAISE EXCEPTION 'Nonce reutilizado.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.enroll_totp(editor, 1, next_factor, 1, decode('01', 'hex'), cipher, tag);
    RAISE EXCEPTION 'Envelope inválido aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: fator pendente, unicidade por conta e nonce, formato do envelope';

  step := floor(extract(epoch FROM clock_timestamp()) / 30)::bigint;
  BEGIN
    PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step, false);
    RAISE EXCEPTION 'Fator pendente autenticou.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.accept_totp_step(editor, 1, factor, step, true);
    RAISE EXCEPTION 'Fator de outra conta ativado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.accept_totp_step(admin, 2, factor, step, true);
    RAISE EXCEPTION 'Versão incorreta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step, true);
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors WHERE id = factor
    AND state = 'active' AND last_accepted_timestep = step AND activated_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Ativação não persistiu.'; END IF;
  RAISE NOTICE 'OK: ativação consome contador, exige conta e versão atuais';

  BEGIN
    PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step, false);
    RAISE EXCEPTION 'Replay de ativação aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step + 10, false);
    RAISE EXCEPTION 'Contador futuro distante aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step - 10, false);
    RAISE EXCEPTION 'Contador passado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step + 1, false);
  BEGIN
    UPDATE ntc_identity.totp_factors SET last_accepted_timestep = step WHERE id = factor;
    RAISE EXCEPTION 'Regressão direta do contador aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: replay, regressão e períodos fora da janela recusados';

  -- Fixture de expiração: inserir diretamente apenas neste teste do proprietário.
  INSERT INTO ntc_identity.totp_factors (
    id, account_id, enrollment_version, key_version, nonce, ciphertext, auth_tag,
    created_at, expires_at
  ) VALUES (
    expired, editor, 1, 1, decode(repeat('05', 12), 'hex'), cipher, tag,
    statement_timestamp() - interval '11 minutes', statement_timestamp() - interval '1 minute'
  );
  BEGIN
    PERFORM ntc_identity.accept_totp_step(editor, 1, expired, step, true);
    RAISE EXCEPTION 'Inscrição expirada ativada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.revoke_totp(editor, 1, expired);
  PERFORM ntc_identity.enroll_totp(editor, 1, next_factor, 1, decode(repeat('06', 12), 'hex'), cipher, tag);
  UPDATE ntc_identity.accounts SET role = 'author' WHERE id = editor;
  BEGIN
    PERFORM ntc_identity.accept_totp_step(editor, 2, next_factor, step, true);
    RAISE EXCEPTION 'Inscrição obsoleta ativada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE ntc_identity.accounts SET status = 'suspended' WHERE id = editor;
  BEGIN
    PERFORM ntc_identity.revoke_totp(editor, 3, next_factor);
    RAISE EXCEPTION 'Conta suspensa operou fator.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: expiração, mudança de versão e suspensão bloqueiam inscrição';

  PERFORM ntc_identity.revoke_totp(admin, 1, factor);
  BEGIN
    PERFORM ntc_identity.accept_totp_step(admin, 1, factor, step + 1, false);
    RAISE EXCEPTION 'Fator revogado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM ntc_identity.totp_factors WHERE id = factor;
    RAISE EXCEPTION 'Exclusão de fator aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE ntc_identity.totp_factors SET state = 'active', revoked_at = NULL WHERE id = factor;
    RAISE EXCEPTION 'Fator revogado reativado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.enroll_totp(admin, 1, gen_random_uuid(), 1, nonce, cipher, tag);
    RAISE EXCEPTION 'Nonce de fator revogado reutilizado.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF has_table_privilege('ntc_cms_identity_issuer_poc', 'ntc_identity.totp_factors', 'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('ntc_cms_identity_consumer_poc', 'ntc_identity.totp_factors', 'SELECT,INSERT,UPDATE,DELETE')
    OR EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'ntc_identity' AND p.proname IN (
        'guard_totp_factor', 'require_totp_account', 'enroll_totp', 'accept_totp_step', 'revoke_totp'
      ) AND (p.prosecdef OR has_function_privilege('ntc_cms_identity_issuer_poc', p.oid, 'EXECUTE')
        OR has_function_privilege('ntc_cms_identity_consumer_poc', p.oid, 'EXECUTE')
        OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'))
    )
  THEN RAISE EXCEPTION 'Privilégio MFA indevido.'; END IF;
  RAISE NOTICE 'OK: revogação terminal, retenção de nonce e fronteira sem grants';
END;
$test$;
ROLLBACK;

DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN RAISE EXCEPTION 'Rollback deixou dados sintéticos.'; END IF;
  RAISE NOTICE 'OK: rollback integral dos fatores e contas sintéticas';
END;
$verify$;
