BEGIN;

DO $ntc_mfa_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_poc' OR current_user <> 'ntc_cms_poc'
    OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.users_sessions)
    OR EXISTS (SELECT 1 FROM public.foundation_probes)
    OR NOT EXISTS (
      SELECT 1 FROM public.ntc_identity_bootstrap WHERE singleton = 1 AND consumed
    )
  THEN
    RAISE EXCEPTION 'Fixture MFA fora do ambiente esperado.';
  END IF;
END
$ntc_mfa_fixture$;

ALTER TABLE public.users_sessions ADD COLUMN binding_probe varchar;

CREATE TABLE public.ntc_mfa_binding_probe (
  session_id varchar PRIMARY KEY REFERENCES public.users_sessions(id) ON DELETE CASCADE,
  marker varchar NOT NULL
);

COMMIT;
