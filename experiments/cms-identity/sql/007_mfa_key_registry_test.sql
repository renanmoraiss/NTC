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

-- Registro experimental: não registra ou migra fatores existentes.
DO $empty$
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
    RAISE EXCEPTION 'A operação exige esquema experimental vazio.';
  END IF;
END;
$empty$;

DO $test$
DECLARE
  first_key uuid := gen_random_uuid();
  second_key uuid := gen_random_uuid();
  capability name;
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR (SELECT count(*) FROM ntc_identity.mfa_key_control WHERE singleton) <> 1
  THEN
    RAISE EXCEPTION 'Registro experimental não vazio.';
  END IF;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_key_use(1, first_key);
    RAISE EXCEPTION 'Reserva sem chave ativa.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF ntc_identity.rotate_mfa_key(0, first_key) <> 1 THEN
    RAISE EXCEPTION 'Bootstrap divergente.';
  END IF;
  IF ntc_identity.reserve_mfa_key_use(1, first_key) <> 1 THEN
    RAISE EXCEPTION 'Primeira reserva divergente.';
  END IF;
  IF ntc_identity.reserve_mfa_key_use(1, first_key) <> 2 THEN
    RAISE EXCEPTION 'Segunda reserva divergente.';
  END IF;
  RAISE NOTICE 'OK: bootstrap único e reservas monotônicas';

  BEGIN
    PERFORM ntc_identity.rotate_mfa_key(0, second_key);
    RAISE EXCEPTION 'Versão obsoleta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.rotate_mfa_key(1, first_key);
    RAISE EXCEPTION 'Identificador de chave reutilizado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_key_use(1, second_key);
    RAISE EXCEPTION 'Identificador incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF ntc_identity.rotate_mfa_key(1, second_key) <> 2 THEN
    RAISE EXCEPTION 'Rotação divergente.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions
    WHERE version = 1 AND state = 'decrypt_only' AND key_id = first_key AND reserved_uses = 2)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions
      WHERE version = 2 AND state = 'active' AND key_id = second_key AND reserved_uses = 0)
  THEN
    RAISE EXCEPTION 'Estado de rotação divergente.';
  END IF;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_key_use(1, first_key);
    RAISE EXCEPTION 'Reserva em chave anterior aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: rotação compare-and-set e chave anterior somente leitura';

  -- Somente fixture proprietária: aproximar o limite sem um milhão de operações.
  UPDATE ntc_identity.mfa_key_versions SET reserved_uses = 1048575 WHERE version = 2;
  IF ntc_identity.reserve_mfa_key_use(2, second_key) <> 1048576 THEN
    RAISE EXCEPTION 'Última reserva divergente.';
  END IF;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_key_use(2, second_key);
    RAISE EXCEPTION 'Orçamento excedido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE ntc_identity.mfa_key_versions SET reserved_uses = 0 WHERE version = 2;
    RAISE EXCEPTION 'Contador regrediu.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: orçamento esgotado e contador sem regressão';

  BEGIN
    UPDATE ntc_identity.mfa_key_versions SET key_id = gen_random_uuid() WHERE version = 2;
    RAISE EXCEPTION 'Identificador alterado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE ntc_identity.mfa_key_versions SET state = 'active' WHERE version = 1;
    RAISE EXCEPTION 'Chave anterior reativada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM ntc_identity.mfa_key_versions WHERE version = 1;
    RAISE EXCEPTION 'Histórico removido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    TRUNCATE ntc_identity.mfa_key_versions;
    RAISE EXCEPTION 'Histórico truncado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: identidade e histórico imutáveis';

  FOR capability IN SELECT unnest(ARRAY[
    'ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc',
    'ntc_cms_mfa_issuer_poc', 'ntc_cms_mfa_verifier_poc'
  ]::name[]) LOOP
    IF has_table_privilege(capability, 'ntc_identity.mfa_key_control',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_table_privilege(capability, 'ntc_identity.mfa_key_versions',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(capability, 'ntc_identity.mfa_key_control',
        'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_any_column_privilege(capability, 'ntc_identity.mfa_key_versions',
        'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_function_privilege(capability, 'ntc_identity.rotate_mfa_key(integer,uuid)', 'EXECUTE')
      OR has_function_privilege(capability, 'ntc_identity.reserve_mfa_key_use(integer,uuid)', 'EXECUTE')
      OR has_function_privilege(capability, 'ntc_identity.guard_mfa_key_version()', 'EXECUTE')
    THEN
      RAISE EXCEPTION 'Capacidade operacional obteve gestão de chaves.';
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.oid IN (
      'ntc_identity.rotate_mfa_key(integer,uuid)'::regprocedure,
      'ntc_identity.reserve_mfa_key_use(integer,uuid)'::regprocedure,
      'ntc_identity.guard_mfa_key_version()'::regprocedure
    ) AND a.grantee = 0
  ) THEN
    RAISE EXCEPTION 'Função de chaves acessível a PUBLIC.';
  END IF;
  RAISE NOTICE 'OK: gestão de chaves sem grants operacionais ou PUBLIC';
END;
$test$;
ROLLBACK;

DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR (SELECT count(*) FROM ntc_identity.mfa_key_control WHERE singleton) <> 1
  THEN
    RAISE EXCEPTION 'Rollback não preservou registro.';
  END IF;
  RAISE NOTICE 'OK: rollback integral do registro de chaves';
END;
$empty$;
