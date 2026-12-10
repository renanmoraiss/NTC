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

-- Reserva experimental: não altera fatores existentes.
DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR EXISTS (SELECT 1 FROM ntc_identity.invitations)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_challenges)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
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
  factor2 uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
  ticket2 uuid := gen_random_uuid();
  key1 uuid := gen_random_uuid();
  key2 uuid := gen_random_uuid();
  proof record;
  capability name;
  n bytea := decode(repeat('01', 12), 'hex');
  c bytea := decode(repeat('02', 20), 'hex');
  t bytea := decode(repeat('03', 16), 'hex');
BEGIN
  account_id := ntc_identity.bootstrap_admin('enrollment@ntc.example');
  BEGIN
    PERFORM ntc_identity.reserve_mfa_enrollment(ticket, account_id, 1, factor);
    RAISE EXCEPTION 'Reserva sem chave aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM ntc_identity.rotate_mfa_key(0, key1);
  SELECT * INTO STRICT proof FROM ntc_identity.reserve_mfa_enrollment(ticket, account_id, 1, factor);
  IF proof.key_version <> 1 OR proof.key_id <> key1 OR proof.ordinal <> '1' THEN
    RAISE EXCEPTION 'Reserva divergente.';
  END IF;
  BEGIN
    PERFORM ntc_identity.reserve_mfa_enrollment(ticket, account_id, 1, factor);
    RAISE EXCEPTION 'Reserva duplicada aceita.';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF (SELECT reserved_uses FROM ntc_identity.mfa_key_versions WHERE version = 1) <> 1 THEN
    RAISE EXCEPTION 'Contador divergente.';
  END IF;
  RAISE NOTICE 'OK: reserva vinculada, duplicidade e contador';

  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket, account_id, 1, factor2, 1, key1, n, c, t);
    RAISE EXCEPTION 'Fator incorreto aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket, account_id, 2, factor, 1, key1, n, c, t);
    RAISE EXCEPTION 'Versão de conta incorreta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket, account_id, 1, factor, 1, key2, n, c, t);
    RAISE EXCEPTION 'Chave incorreta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'OK: publicação revalida os vínculos';

  PERFORM ntc_identity.rotate_mfa_key(1, key2);
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket, account_id, 1, factor, 1, key1, n, c, t);
    RAISE EXCEPTION 'Publicação obsoleta aceita.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations WHERE published_at IS NOT NULL)
    OR (SELECT reserved_uses FROM ntc_identity.mfa_key_versions WHERE version = 1) <> 1
  THEN
    RAISE EXCEPTION 'Rotação recuperou reserva ou publicou fator.';
  END IF;
  RAISE NOTICE 'OK: rotação rejeita publicação obsoleta sem recuperar reserva';

  PERFORM ntc_identity.reserve_mfa_enrollment(ticket2, account_id, 1, factor2);
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket2, account_id, 1, factor2, 2, key2, n, c, t);
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Rollback sintético.';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations WHERE published_at IS NOT NULL)
  THEN
    RAISE EXCEPTION 'Publicação parcial.';
  END IF;
  -- Somente fixture SQL: demonstra atomicidade; o futuro serviço não repete reservas.
  IF ntc_identity.publish_mfa_enrollment(ticket2, account_id, 1, factor2, 2, key2, n, c, t) <> factor2
  THEN
    RAISE EXCEPTION 'Publicação divergente.';
  END IF;
  BEGIN
    PERFORM ntc_identity.publish_mfa_enrollment(ticket2, account_id, 1, factor2, 2, key2, n, c, t);
    RAISE EXCEPTION 'Replay aceito.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF NOT EXISTS (SELECT 1 FROM ntc_identity.totp_factors WHERE id = factor2 AND key_version = 2)
    OR NOT EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations
      WHERE id = ticket2 AND published_at IS NOT NULL)
  THEN
    RAISE EXCEPTION 'Estado final divergente.';
  END IF;
  RAISE NOTICE 'OK: publicação atômica, rollback e replay recusado';

  BEGIN
    DELETE FROM ntc_identity.mfa_enrollment_reservations WHERE id = ticket;
    RAISE EXCEPTION 'Reserva removida.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE ntc_identity.mfa_enrollment_reservations SET published_at = NULL WHERE id = ticket2;
    RAISE EXCEPTION 'Reserva reaberta.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  FOR capability IN SELECT unnest(ARRAY[
    'ntc_cms_identity_issuer_poc', 'ntc_cms_identity_consumer_poc',
    'ntc_cms_mfa_issuer_poc', 'ntc_cms_mfa_verifier_poc'
  ]::name[]) LOOP
    IF has_table_privilege(capability, 'ntc_identity.mfa_enrollment_reservations',
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(capability, 'ntc_identity.mfa_enrollment_reservations',
        'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_function_privilege(capability, 'ntc_identity.reserve_mfa_enrollment(uuid,uuid,bigint,uuid)', 'EXECUTE')
      OR has_function_privilege(capability,
        'ntc_identity.publish_mfa_enrollment(uuid,uuid,bigint,uuid,integer,uuid,bytea,bytea,bytea)', 'EXECUTE')
    THEN
      RAISE EXCEPTION 'Capacidade operacional recebeu inscrição.';
    END IF;
  END LOOP;
  RAISE NOTICE 'OK: reserva imutável e sem grants operacionais';
END;
$test$;
ROLLBACK;

DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.mfa_enrollment_reservations)
    OR EXISTS (SELECT 1 FROM ntc_identity.mfa_key_versions)
    OR EXISTS (SELECT 1 FROM ntc_identity.totp_factors)
    OR EXISTS (SELECT 1 FROM ntc_identity.accounts)
  THEN
    RAISE EXCEPTION 'Rollback não preservou ambiente.';
  END IF;
  RAISE NOTICE 'OK: rollback integral das fixtures de inscrição';
END;
$empty$;
