BEGIN;

DO $ntc_mfa_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_poc' OR current_user <> 'ntc_cms_poc'
    OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.users_sessions)
    OR EXISTS (SELECT 1 FROM public.ntc_native_totp)
  THEN
    RAISE EXCEPTION 'Fixture MFA fora do ambiente esperado.';
  END IF;
END
$ntc_mfa_fixture$;

ALTER TABLE public.users_sessions ADD COLUMN mfa_factor varchar;
ALTER TABLE public.users_sessions ADD COLUMN mfa_seen timestamptz(3);
ALTER TABLE public.users_sessions ADD CONSTRAINT ntc_mfa_seen_pair
  CHECK ((mfa_factor IS NULL) = (mfa_seen IS NULL));

CREATE TABLE public.ntc_native_recovery (
  factor_id uuid NOT NULL REFERENCES public.ntc_native_totp(factor_id) ON DELETE CASCADE,
  digest varchar(64) NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (factor_id, digest)
);

COMMIT;
