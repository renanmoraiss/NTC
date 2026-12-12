-- Exclusivo do banco efêmero da foundation no CI; não é migration de produção.
BEGIN;
LOCK TABLE public.users, public.users_sessions IN ACCESS EXCLUSIVE MODE;
DO $ntc_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_poc'
     OR current_user <> 'ntc_cms_poc'
     OR EXISTS (SELECT 1 FROM public.users)
     OR EXISTS (SELECT 1 FROM public.users_sessions)
     OR EXISTS (SELECT 1 FROM public.foundation_probes) THEN
    RAISE EXCEPTION 'Banco de fixture não autorizado ou não vazio';
  END IF;
END;
$ntc_fixture$;

CREATE TYPE public.enum_users_role AS ENUM ('administrator', 'editor', 'author');
CREATE TYPE public.enum_users_status AS ENUM ('active', 'suspended');
ALTER TABLE public.users
  ADD COLUMN role public.enum_users_role NOT NULL,
  ADD COLUMN status public.enum_users_status NOT NULL,
  ADD COLUMN _verified boolean,
  ADD COLUMN _verification_token varchar;
COMMIT;
