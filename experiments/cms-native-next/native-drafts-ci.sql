-- Somente no banco integrado descartável, após instalação da trilha de segurança.
BEGIN;

DO $ntc_drafts_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_poc' OR current_user <> 'postgres'
    OR NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ntc_cms_history_poc')
    OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.entries)
    OR EXISTS (SELECT 1 FROM public._entries_v)
    OR NOT EXISTS (SELECT 1 FROM public.ntc_identity_bootstrap WHERE singleton = 1 AND consumed)
  THEN
    RAISE EXCEPTION 'Fixture editorial fora do ambiente esperado.';
  END IF;
END
$ntc_drafts_fixture$;

-- Identifica exclusivamente rascunhos gerados pelo serviço escalar. Não adotar importados.
CREATE TABLE ntc_security.draft_heads (
  entry_id integer PRIMARY KEY REFERENCES public.entries(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  review_revision integer CHECK (review_revision IS NULL OR review_revision = revision),
  review_round integer NOT NULL DEFAULT 0 CHECK (review_round >= 0),
  review_state varchar(12) NOT NULL DEFAULT 'editing'
    CHECK (review_state IN ('editing', 'submitted', 'approved', 'rejected')),
  CHECK (
    (review_state IN ('editing', 'rejected') AND review_revision IS NULL)
    OR (review_state IN ('submitted', 'approved') AND review_revision IS NOT NULL)
  ),
  CHECK (review_state = 'editing' OR review_round > 0)
);
REVOKE ALL ON ntc_security.draft_heads FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE (revision, review_revision, review_round, review_state) ON ntc_security.draft_heads TO ntc_cms_poc;

COMMIT;
