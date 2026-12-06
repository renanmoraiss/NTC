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
  admin_id uuid;
  editor_id uuid;
  second_admin uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Teste exige esquema recém-criado e vazio.';
  END IF;

  BEGIN
    INSERT INTO ntc_identity.accounts (email, role, status)
    VALUES ('author@ntc.example', 'author', 'invited');
    RAISE EXCEPTION 'Primeira conta não administrativa foi aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: primeira conta exige administrador ativo';

  admin_id := ntc_identity.bootstrap_admin('admin@ntc.example');
  BEGIN
    PERFORM ntc_identity.bootstrap_admin('duplicate@ntc.example');
    RAISE EXCEPTION 'Bootstrap repetido foi aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: bootstrap único';

  BEGIN
    INSERT INTO ntc_identity.accounts (email, role, status)
    VALUES ('admin@ntc.example', 'editor', 'invited');
    RAISE EXCEPTION 'E-mail duplicado foi aceito.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO ntc_identity.accounts (email, role, status)
    VALUES ('ADMIN@ntc.example', 'editor', 'invited');
    RAISE EXCEPTION 'E-mail não canônico foi aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: unicidade e e-mail canônico';

  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('admin@ntc.example', 'administrator', 'active')
  ON CONFLICT (email) DO NOTHING;
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('admin@ntc.example', 'administrator', 'active')
  ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role;
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.control WHERE singleton AND active_administrators = 1
  ) THEN
    RAISE EXCEPTION 'UPSERT alterou indevidamente o contador.';
  END IF;
  RAISE NOTICE 'OK: conflitos de inserção não duplicam o contador';

  BEGIN
    INSERT INTO ntc_identity.accounts (email, role, status)
    VALUES ('bad@ntc.example', 'root', 'active');
    RAISE EXCEPTION 'Papel inválido foi aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: papel inválido bloqueado';

  BEGIN
    UPDATE ntc_identity.accounts SET status = 'suspended' WHERE id = admin_id;
    RAISE EXCEPTION 'Suspensão do último administrador foi aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE ntc_identity.accounts SET role = 'editor' WHERE id = admin_id;
    RAISE EXCEPTION 'Rebaixamento do último administrador foi aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: último administrador protegido';

  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('editor@ntc.example', 'editor', 'invited') RETURNING id INTO editor_id;

  UPDATE ntc_identity.accounts SET status = 'active' WHERE id = editor_id;
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.accounts
    WHERE id = editor_id AND status = 'active' AND security_version = 2
  ) THEN
    RAISE EXCEPTION 'Ativação ou versão incorreta.';
  END IF;
  BEGIN
    UPDATE ntc_identity.accounts SET status = 'invited' WHERE id = editor_id;
    RAISE EXCEPTION 'Transição inválida foi aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE ntc_identity.accounts SET email = 'changed@ntc.example' WHERE id = editor_id;
    RAISE EXCEPTION 'Alteração direta de e-mail foi aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE ntc_identity.accounts SET security_version = 999 WHERE id = editor_id;
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.accounts WHERE id = editor_id AND security_version = 2
  ) THEN
    RAISE EXCEPTION 'Versão de segurança alterável diretamente.';
  END IF;
  RAISE NOTICE 'OK: transições, identidade imutável e versão controlada';

  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES ('second@ntc.example', 'administrator', 'active') RETURNING id INTO second_admin;
  UPDATE ntc_identity.accounts SET status = 'suspended' WHERE id = admin_id;
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.accounts
    WHERE id = admin_id AND status = 'suspended' AND security_version = 2
  ) OR NOT EXISTS (
    SELECT 1 FROM ntc_identity.control
    WHERE singleton AND initialized AND active_administrators = 1
  ) THEN
    RAISE EXCEPTION 'Suspensão válida ou contador incorreto.';
  END IF;
  BEGIN
    UPDATE ntc_identity.accounts SET role = 'author' WHERE id = second_admin;
    RAISE EXCEPTION 'Rebaixamento do administrador restante foi aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM ntc_identity.accounts WHERE id = editor_id;
    RAISE EXCEPTION 'Exclusão foi aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    TRUNCATE ntc_identity.accounts;
    RAISE EXCEPTION 'TRUNCATE foi aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: suspensão válida, contador e bloqueio de exclusão';

  IF (SELECT active_administrators FROM ntc_identity.control WHERE singleton)
    <> (SELECT count(*) FROM ntc_identity.accounts
        WHERE role = 'administrator' AND status = 'active')
  THEN
    RAISE EXCEPTION 'Contador diverge das contas.';
  END IF;
END;
$test$;
ROLLBACK;

DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Rollback não preservou o estado inicial.';
  END IF;
  RAISE NOTICE 'OK: rollback integral; nenhum usuário de teste persistido';
END;
$verify$;
