BEGIN;

DO $ntc_restore_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_restore_poc' OR current_user <> 'postgres'
    OR (SELECT count(*) FROM public.users) <> 1
    OR (SELECT count(*) FROM public.users_sessions) <> 1
    OR (SELECT count(*) FROM public.ntc_native_totp) <> 1
    OR (SELECT count(*) FROM public.ntc_native_recovery) <> 8
    OR (SELECT count(*) FROM public.foundation_probes) <> 1
  THEN
    RAISE EXCEPTION 'Restauração sintética fora do contrato.';
  END IF;
END
$ntc_restore_fixture$;

DELETE FROM public.users_sessions;
DELETE FROM public.ntc_native_recovery;
DELETE FROM public.ntc_native_totp;
DELETE FROM ntc_security.admission;
UPDATE public.users SET status = 'suspended', _verified = false,
  _verificationtoken = NULL, reset_password_token = NULL,
  reset_password_expiration = NULL, reset_password_requested_at = NULL,
  hash = NULL, salt = NULL, login_attempts = 0, lock_until = NULL;

COMMIT;
