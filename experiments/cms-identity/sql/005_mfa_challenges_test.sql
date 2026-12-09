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
  enrollment uuid := gen_random_uuid();
  authentication uuid := gen_random_uuid();
  expired uuid := gen_random_uuid();
  stale uuid := gen_random_uuid();
  revoked uuid := gen_random_uuid();
  editor_factor uuid := gen_random_uuid();
  v bytea := decode(repeat('11', 32), 'hex');
  w bytea := decode(repeat('22', 32), 'hex');
  x bytea := decode(repeat('33', 32), 'hex');
  y bytea := decode(repeat('44', 32), 'hex');
  z bytea := decode(repeat('55', 32), 'hex');
  step bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Teste exige esquema experimental vazio.';
  END IF;
  admin := ntc_identity.bootstrap_admin('challenge-admin@ntc.example');
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('challenge-editor@ntc.example', 'editor', 'active') RETURNING id INTO editor;
  PERFORM ntc_identity.enroll_totp(admin, 1, factor, 1, decode(repeat('01', 12), 'hex'),
    decode(repeat('02', 20), 'hex'), decode(repeat('03', 16), 'hex'));
  PERFORM ntc_identity.issue_mfa_challenge(admin, 1, factor, enrollment, 'enrollment', v);
  BEGIN
    PERFORM ntc_identity.issue_mfa_challenge(admin, 1, factor, gen_random_uuid(), 'authentication', w);
    RAISE EXCEPTION 'Autenticação com fator pendente aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.issue_mfa_challenge(editor, 1, factor, gen_random_uuid(), 'enrollment', w);
    RAISE EXCEPTION 'Fator de outra conta aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.issue_mfa_challenge(admin, 1, factor, gen_random_uuid(), 'enrollment', v);
    RAISE EXCEPTION 'Verificador duplicado aceito.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: emissão exige fator e propósito compatíveis, verificador único';

  step := floor(extract(epoch FROM clock_timestamp()) / 30)::bigint;
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, enrollment, 'enrollment', w, step);
    RAISE EXCEPTION 'Verificador incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, enrollment, 'authentication', v, step);
    RAISE EXCEPTION 'Propósito incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, enrollment, 'enrollment', v, step + 10);
    RAISE EXCEPTION 'Contador fora da janela aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges WHERE id = enrollment AND consumed_at IS NULL)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors WHERE id = factor
      AND state = 'pending' AND last_accepted_timestep IS NULL)
  THEN RAISE EXCEPTION 'Falha alterou estado.'; END IF;
  RAISE NOTICE 'OK: verificador, propósito e contador inválidos não consomem desafio';

  PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, enrollment, 'enrollment', v, step);
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges WHERE id = enrollment AND consumed_at IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors WHERE id = factor
      AND state = 'active' AND last_accepted_timestep = step)
  THEN RAISE EXCEPTION 'Ativação e consumo não persistiram.'; END IF;
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, enrollment, 'enrollment', v, step);
    RAISE EXCEPTION 'Replay do desafio aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.issue_mfa_challenge(admin, 1, factor, authentication, 'authentication', w);
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, authentication, 'authentication', w, step);
    RAISE EXCEPTION 'Replay do contador em outro desafio aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO ntc_identity.mfa_challenges (
    id, account_id, factor_id, security_version, purpose, verifier, created_at, expires_at
  ) VALUES (expired, admin, factor, 1, 'authentication', x,
    statement_timestamp() - interval '6 minutes', statement_timestamp() - interval '1 minute');
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, expired, 'authentication', x, step + 1);
    RAISE EXCEPTION 'Desafio expirado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.consume_mfa_challenge(admin, 1, factor, authentication, 'authentication', w, step + 1);
  RAISE NOTICE 'OK: ativação e autenticação consomem desafio e contador juntos';

  PERFORM ntc_identity.enroll_totp(editor, 1, editor_factor, 1, decode(repeat('04', 12), 'hex'),
    decode(repeat('02', 20), 'hex'), decode(repeat('03', 16), 'hex'));
  step := floor(extract(epoch FROM clock_timestamp()) / 30)::bigint;
  PERFORM ntc_identity.accept_totp_step(editor, 1, editor_factor, step, true);
  PERFORM ntc_identity.issue_mfa_challenge(editor, 1, editor_factor, stale, 'authentication', y);
  UPDATE ntc_identity.accounts SET role = 'author' WHERE id = editor;
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(editor, 1, editor_factor, stale, 'authentication', y, step + 1);
    RAISE EXCEPTION 'Versão obsoleta da conta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(editor, 2, editor_factor, stale, 'authentication', y, step + 1);
    RAISE EXCEPTION 'Desafio de versão obsoleta aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.issue_mfa_challenge(editor, 2, editor_factor, revoked, 'authentication', z);
  PERFORM ntc_identity.revoke_totp(editor, 2, editor_factor);
  BEGIN
    PERFORM ntc_identity.consume_mfa_challenge(editor, 2, editor_factor, revoked, 'authentication', z, step + 1);
    RAISE EXCEPTION 'Desafio de fator revogado aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges
    WHERE id IN (expired, stale, revoked) AND consumed_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Desafio indisponível consumido.'; END IF;
  RAISE NOTICE 'OK: expiração, versão e revogação impedem consumo';

  BEGIN
    UPDATE ntc_identity.mfa_challenges SET consumed_at = NULL WHERE id = enrollment;
    RAISE EXCEPTION 'Desafio reaberto.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM ntc_identity.mfa_challenges WHERE id = enrollment;
    RAISE EXCEPTION 'Desafio removido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF has_table_privilege('ntc_cms_identity_issuer_poc', 'ntc_identity.mfa_challenges', 'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('ntc_cms_identity_consumer_poc', 'ntc_identity.mfa_challenges', 'SELECT,INSERT,UPDATE,DELETE')
    OR EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'ntc_identity' AND p.proname IN (
        'guard_mfa_challenge', 'issue_mfa_challenge', 'consume_mfa_challenge'
      ) AND (p.prosecdef OR has_function_privilege('ntc_cms_identity_issuer_poc', p.oid, 'EXECUTE')
        OR has_function_privilege('ntc_cms_identity_consumer_poc', p.oid, 'EXECUTE')
        OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'))
    )
  THEN RAISE EXCEPTION 'Privilégio MFA indevido.'; END IF;
  RAISE NOTICE 'OK: consumo terminal e fronteira sem grants';
END;
$test$;
ROLLBACK;

DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN RAISE EXCEPTION 'Rollback deixou dados sintéticos.'; END IF;
  RAISE NOTICE 'OK: rollback integral de desafios e fatores';
END;
$verify$;
