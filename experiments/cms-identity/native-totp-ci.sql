BEGIN;

DO $ntc_totp_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_poc' OR current_user <> 'ntc_cms_poc'
    OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.users_sessions)
    OR EXISTS (SELECT 1 FROM public.foundation_probes)
    OR NOT EXISTS (
      SELECT 1 FROM public.ntc_identity_bootstrap WHERE singleton = 1 AND consumed
    )
  THEN
    RAISE EXCEPTION 'Fixture TOTP fora do ambiente esperado.';
  END IF;
END
$ntc_totp_fixture$;

CREATE TABLE public.ntc_native_totp (
  account_id integer PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  factor_id uuid NOT NULL UNIQUE,
  envelope varchar(103) NOT NULL,
  state varchar NOT NULL CHECK (state IN ('pending', 'active')),
  enrollment_sid varchar,
  pending_until timestamptz,
  last_step bigint CHECK (last_step >= 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  locked_until timestamptz,
  CHECK (
    (state = 'pending' AND enrollment_sid IS NOT NULL AND pending_until IS NOT NULL
      AND last_step IS NULL AND locked_until IS NULL)
    OR
    (state = 'active' AND enrollment_sid IS NULL AND pending_until IS NULL
      AND last_step IS NOT NULL
      AND ((attempts = 5 AND locked_until IS NOT NULL)
        OR (attempts < 5 AND locked_until IS NULL)))
  )
);

COMMIT;
