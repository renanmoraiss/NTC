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

-- Controle experimental: não altera fatores ou reservas existentes.
DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations)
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
  account_id uuid;
  factor uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
  key1 uuid := gen_random_uuid();
  key2 uuid := gen_random_uuid();
  epoch_number bigint;
  capability name;
  n bytea := decode(repeat('01', 12), 'hex');
  c bytea := decode(repeat('02', 20), 'hex');
  t bytea := decode(repeat('03', 16), 'hex');
BEGIN
  account_id := ntc_identity.bootstrap_admin('recovery@ntc.example');
  PERFORM ntc_identity.rotate_mfa_key(0, key1);
  PERFORM ntc_identity.reserve_mfa_enrollment(ticket, account_id, 1, factor);
  epoch_number := ntc_identity.begin_mfa_key_recovery();
  IF epoch_number <> 1 THEN RAISE EXCEPTION 'Epoch divergente.'; END IF;
  BEGIN
    PERFORM ntc_identity.begin_mfa_key_recovery();
    RAISE EXCEPTION 'Recuperação duplicada aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_key_use(1, key1);
    RAISE EXCEPTION 'Reserva durante recuperação.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_enrollment(gen_random_uuid(), account_id, 1, factor);
    RAISE EXCEPTION 'Inscrição durante recuperação.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket, account_id, 1, factor, 1, key1, n, c, t);
    RAISE EXCEPTION 'Publicação durante recuperação.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.rotate_mfa_key(1, key2);
    RAISE EXCEPTION 'Rotação normal durante recuperação.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: bloqueio de reserva, publicação e rotação normal';

  BEGIN
    PERFORM ntc_identity.complete_mfa_key_recovery(2, 10, key2);
    RAISE EXCEPTION 'Epoch incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.complete_mfa_key_recovery(1, 0, key2);
    RAISE EXCEPTION 'Piso regressivo aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.complete_mfa_key_recovery(1, 10, key1);
    RAISE EXCEPTION 'Identificador reutilizado.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF NOT EXISTS (
    SELECT 1 FROM ntc_identity.mfa_key_control WHERE singleton AND recovery_blocked
  ) THEN RAISE EXCEPTION 'Bloqueio perdido.'; END IF;
  RAISE NOTICE 'OK: epoch, piso e identidade revalidados';

  IF ntc_identity.complete_mfa_key_recovery(1, 10, key2) <> 11 THEN
    RAISE EXCEPTION 'Versão não supera piso externo.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions
    WHERE version = 1 AND state = 'decrypt_only' AND reserved_uses = 1)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions
      WHERE version = 11 AND state = 'active' AND reserved_uses = 0)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_control
      WHERE singleton AND NOT recovery_blocked AND last_recovery_floor = 10)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries
      WHERE epoch = 1 AND completed_at IS NOT NULL AND external_floor = 10 AND new_version = 11)
  THEN RAISE EXCEPTION 'Recuperação parcial.'; END IF;
  BEGIN
    PERFORM ntc_identity.complete_mfa_key_recovery(1, 11, gen_random_uuid());
    RAISE EXCEPTION 'Recuperação repetida.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket, account_id, 1, factor, 1, key1, n, c, t);
    RAISE EXCEPTION 'Reserva antiga publicada.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: nova versão, histórico preservado e reserva antiga recusada';

  -- Fixture proprietária: insere fator legado para testar inventário conservador.
  PERFORM ntc_identity.enroll_totp(account_id, 1, factor, 1, n, c, t);
  PERFORM ntc_identity.revoke_totp(account_id, 1, factor);
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_retention_inventory()
    WHERE key_version = 1 AND state = 'decrypt_only' AND factor_refs = 1 AND reservation_refs = 1)
  THEN RAISE EXCEPTION 'Inventário omitiu referência.'; END IF;
  BEGIN
    DELETE FROM ntc_identity.mfa_key_recoveries WHERE epoch = 1;
    RAISE EXCEPTION 'Histórico removido.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: inventário inclui fator revogado e reserva abandonada';

  FOR capability IN SELECT unnest(ARRAY[
    'ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc',
    'ntc_cms_mfa_issuer_poc', 'ntc_cms_mfa_verifier_poc'
  ]::name[]) LOOP
    IF has_table_privilege(capability, 'ntc_identity.mfa_key_recoveries',
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(capability, 'ntc_identity.mfa_key_recoveries',
        'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_function_privilege(capability, 'ntc_identity.begin_mfa_key_recovery()', 'EXECUTE')
      OR has_function_privilege(capability,
        'ntc_identity.complete_mfa_key_recovery(bigint,integer,uuid)', 'EXECUTE')
      OR has_function_privilege(capability, 'ntc_identity.mfa_key_retention_inventory()', 'EXECUTE')
    THEN RAISE EXCEPTION 'Capacidade operacional recebeu recuperação.'; END IF;
  END LOOP;
  RAISE NOTICE 'OK: recuperação sem grants operacionais';
END;
$test$;
ROLLBACK;

DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.mfa_key_recoveries)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_key_control
      WHERE singleton AND NOT recovery_blocked AND recovery_epoch = 0 AND last_recovery_floor = 0)
  THEN RAISE EXCEPTION 'Rollback não preservou ambiente.'; END IF;
  RAISE NOTICE 'OK: rollback integral das fixtures de recuperação';
END;
$empty$;
