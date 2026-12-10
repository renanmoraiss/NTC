\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL synchronous_commit = on;

DO $guard$
BEGIN
  IF current_database() <> 'ntc_cms_authority_poc'
    OR current_user <> 'ntc_cms_authority_poc'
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
    RAISE EXCEPTION 'Banco experimental de autoridade não autorizado.';
  END IF;
END;
$guard$;

DO $test$
DECLARE
  token uuid;
  stale uuid;
  key1 uuid := gen_random_uuid();
  key2 uuid := gen_random_uuid();
  key3 uuid := gen_random_uuid();
BEGIN
  token := ntc_authority.claim();
  BEGIN
    PERFORM ntc_authority.claim();
    RAISE EXCEPTION 'Tentativa duplicada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF ntc_authority.stage(token, key1) <> 1 THEN RAISE EXCEPTION 'Versão inicial.'; END IF;
  BEGIN
    PERFORM ntc_authority.activate(token, 1, key2);
    RAISE EXCEPTION 'Identidade divergente aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_authority.activate(token, 1, key1);
  IF ntc_authority.reserve_use(1, key1) <> 1 THEN RAISE EXCEPTION 'Reserva inicial.'; END IF;
  RAISE NOTICE 'OK: autoridade inicial, tentativa exclusiva e identidade exata';

  PERFORM ntc_authority.fence();
  BEGIN
    PERFORM ntc_authority.reserve_use(1, key1);
    RAISE EXCEPTION 'Uso durante bloqueio.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  stale := ntc_authority.claim();
  BEGIN
    PERFORM ntc_authority.stage(stale, key1);
    RAISE EXCEPTION 'Identidade reutilizada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF ntc_authority.stage(stale, key2) <> 2 THEN RAISE EXCEPTION 'Versão intermediária.'; END IF;
  PERFORM ntc_authority.fence();
  token := ntc_authority.claim();
  BEGIN
    PERFORM ntc_authority.activate(stale, 2, key2);
    RAISE EXCEPTION 'Tentativa antiga aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF ntc_authority.stage(token, key3) <> 3 THEN RAISE EXCEPTION 'Regressão de versão.'; END IF;
  PERFORM ntc_authority.activate(token, 3, key3);
  RAISE NOTICE 'OK: bloqueio e candidato abandonado sem reutilização';

  BEGIN
    PERFORM ntc_authority.reserve_use(1, key1);
    RAISE EXCEPTION 'Uso de versão antiga.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_authority.reserve_use(3, key2);
    RAISE EXCEPTION 'Uso de identidade errada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF ntc_authority.reserve_use(3, key3) <> 1 THEN RAISE EXCEPTION 'Reserva nova.'; END IF;
  BEGIN
    PERFORM ntc_authority.reserve_use(3, key3);
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Rollback de fixture.';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  IF ntc_authority.reserve_use(3, key3) <> 2 THEN RAISE EXCEPTION 'Rollback de reserva.'; END IF;
  RAISE NOTICE 'OK: uso exclusivo e atomicidade do orçamento';

  BEGIN
    UPDATE ntc_authority.key_versions SET reserved_uses = 0 WHERE version = 3;
    RAISE EXCEPTION 'Regressão de orçamento.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM ntc_authority.key_versions WHERE version = 2;
    RAISE EXCEPTION 'Histórico excluído.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    TRUNCATE ntc_authority.control, ntc_authority.key_versions;
    RAISE EXCEPTION 'Histórico truncado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: histórico e contador protegidos';

  IF EXISTS (
    SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'ntc_authority'::regnamespace AND a.grantee = 0
  ) OR EXISTS (
    SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    WHERE c.relnamespace = 'ntc_authority'::regnamespace AND c.relkind = 'r' AND a.grantee = 0
  ) THEN RAISE EXCEPTION 'PUBLIC recebeu acesso.'; END IF;
  RAISE NOTICE 'OK: nenhum acesso público';

  IF NOT EXISTS (SELECT 1 FROM ntc_authority.control WHERE singleton AND high_water = 3
      AND active_version = 3 AND attempt IS NULL AND candidate_version IS NULL)
    OR (SELECT count(*) FROM ntc_authority.key_versions) <> 3
    OR NOT EXISTS (SELECT 1 FROM ntc_authority.key_versions WHERE version = 2
      AND activated_at IS NULL AND reserved_uses = 0)
    OR NOT EXISTS (SELECT 1 FROM ntc_authority.key_versions WHERE version = 3 AND reserved_uses = 2)
  THEN RAISE EXCEPTION 'Estado final divergente.'; END IF;
  RAISE NOTICE 'OK: estado persistido para nova conexão';
END;
$test$;
COMMIT;
