-- Candidato de migration, exclusivo do banco descartável da foundation.
BEGIN;
DO $ntc_bootstrap$
BEGIN
  IF current_database() <> 'ntc_cms_poc'
     OR current_user <> 'ntc_cms_poc'
     OR EXISTS (SELECT 1 FROM public.users_sessions)
     OR EXISTS (SELECT 1 FROM public.foundation_probes) THEN
    RAISE EXCEPTION 'Banco de fixture não autorizado';
  END IF;
END;
$ntc_bootstrap$;

CREATE TABLE public.ntc_identity_bootstrap (
  singleton smallint PRIMARY KEY CHECK (singleton = 1),
  consumed boolean NOT NULL DEFAULT false,
  administrator_id integer,
  CHECK (
    (NOT consumed AND administrator_id IS NULL)
    OR (consumed AND administrator_id IS NOT NULL AND administrator_id > 0)
  )
);
INSERT INTO public.ntc_identity_bootstrap (singleton) VALUES (1);
COMMIT;
