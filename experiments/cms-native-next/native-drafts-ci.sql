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
  approval_media jsonb CHECK (approval_media IS NULL OR jsonb_typeof(approval_media) = 'array'),
  published_revision integer CHECK (published_revision > revision),
  review_state varchar(12) NOT NULL DEFAULT 'editing'
    CHECK (review_state IN ('editing', 'submitted', 'approved', 'rejected')),
  CHECK (
    (review_state IN ('editing', 'rejected') AND review_revision IS NULL)
    OR (review_state IN ('submitted', 'approved') AND review_revision IS NOT NULL)
  ),
  CHECK (review_state = 'editing' OR review_round > 0),
  CHECK (review_state = 'approved' OR approval_media IS NULL),
  CHECK (published_revision IS NULL OR (review_state = 'approved' AND approval_media IS NOT NULL))
);
REVOKE ALL ON ntc_security.draft_heads FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE (revision, review_revision, review_round, review_state, approval_media, published_revision) ON ntc_security.draft_heads TO ntc_cms_poc;

-- Evidência por ciclo, independente da janela de versões e da remoção da fixture editorial.
-- Identificadores históricos deliberadamente não têm FK para entries, users ou versões podáveis.
CREATE TABLE ntc_security.publication_receipts (
  entry_id integer NOT NULL CHECK (entry_id > 0),
  round integer NOT NULL CHECK (round > 0),
  approved_revision integer NOT NULL CHECK (approved_revision > 0),
  published_revision integer NOT NULL UNIQUE CHECK (published_revision > approved_revision),
  publisher_id integer NOT NULL CHECK (publisher_id > 0),
  digest_profile text NOT NULL DEFAULT 'ntc-publication-jsonb-v1'
    CHECK (digest_profile = 'ntc-publication-jsonb-v1'),
  content_digest bytea NOT NULL CHECK (octet_length(content_digest) = 32),
  dependencies jsonb NOT NULL CHECK (jsonb_typeof(dependencies) = 'object'),
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (entry_id, round),
  UNIQUE (entry_id, round, published_revision)
);
CREATE INDEX publication_receipts_entry_revision_idx
  ON ntc_security.publication_receipts (entry_id, published_revision DESC);
CREATE INDEX ntc_published_versions_entry_id_idx
  ON public._entries_v (parent_id, id DESC) WHERE version__status = 'published';
CREATE TABLE ntc_security.publication_withdrawals (
  entry_id integer NOT NULL,
  round integer NOT NULL,
  published_revision integer NOT NULL,
  reopened_revision integer NOT NULL UNIQUE CHECK (reopened_revision > published_revision),
  actor_id integer NOT NULL CHECK (actor_id > 0),
  withdrawn_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (entry_id, round),
  FOREIGN KEY (entry_id, round, published_revision)
    REFERENCES ntc_security.publication_receipts(entry_id, round, published_revision)
);
REVOKE ALL ON ntc_security.publication_receipts, ntc_security.publication_withdrawals FROM PUBLIC;
GRANT SELECT, INSERT ON ntc_security.publication_receipts, ntc_security.publication_withdrawals TO ntc_cms_poc;

-- Barreira complementar à poda da aplicação. Diferida para permitir o descarte
-- transacional do documento sintético inteiro; não autoriza exclusão institucional.
CREATE FUNCTION ntc_security.guard_protected_version_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.entries WHERE id = OLD.parent_id)
    AND (
      EXISTS (SELECT 1 FROM ntc_security.draft_heads h
        WHERE h.entry_id = OLD.parent_id
          AND OLD.id IN (h.revision, h.review_revision, h.published_revision))
      OR EXISTS (SELECT 1 FROM ntc_security.publication_receipts r
        WHERE r.entry_id = OLD.parent_id
          AND OLD.id IN (r.approved_revision, r.published_revision))
      OR EXISTS (SELECT 1 FROM ntc_security.publication_withdrawals w
        WHERE w.entry_id = OLD.parent_id AND OLD.id = w.reopened_revision)
    )
  THEN
    RAISE EXCEPTION 'Exclusão de revisão editorial protegida.'
      USING ERRCODE = '23514', CONSTRAINT = 'ntc_protected_version_delete';
  END IF;
  RETURN NULL;
END
$guard$;
REVOKE ALL ON FUNCTION ntc_security.guard_protected_version_delete() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ntc_security.guard_protected_version_delete() TO ntc_cms_poc;
CREATE CONSTRAINT TRIGGER ntc_protected_version_delete
AFTER DELETE ON public._entries_v DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION ntc_security.guard_protected_version_delete();

-- Armazenamento privado, sem caminhos de arquivo nem acesso genérico do Payload.
-- A FK composta vincula o binário ao mesmo proprietário do registro nativo.
ALTER TABLE public.media ADD CONSTRAINT ntc_media_owner_key UNIQUE (id, owner_id);
CREATE TABLE ntc_security.media_blobs (
  media_id integer PRIMARY KEY,
  owner_id integer NOT NULL,
  digest bytea NOT NULL CHECK (octet_length(digest) = 32),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 5242880),
  CHECK (sha256(bytes) = digest),
  UNIQUE (owner_id, digest),
  FOREIGN KEY (media_id, owner_id) REFERENCES public.media(id, owner_id) ON DELETE CASCADE
);
REVOKE ALL ON ntc_security.media_blobs FROM PUBLIC;
GRANT SELECT, INSERT ON ntc_security.media_blobs TO ntc_cms_poc;

-- Histórico da decisão vinculado ao digest imutável e ao proprietário.
ALTER TABLE ntc_security.media_blobs ADD UNIQUE (media_id, owner_id, digest);
CREATE TABLE ntc_security.media_rights_decisions (
  media_id integer NOT NULL,
  round integer NOT NULL CHECK (round > 0),
  owner_id integer NOT NULL CHECK (owner_id > 0),
  reviewer_id integer NOT NULL CHECK (reviewer_id > 0),
  digest bytea NOT NULL,
  decision varchar(12) NOT NULL CHECK (decision IN ('authorize', 'revoke')),
  evidence varchar(120) NOT NULL CHECK (evidence ~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,119}$'),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (media_id, round),
  FOREIGN KEY (media_id, owner_id, digest)
    REFERENCES ntc_security.media_blobs(media_id, owner_id, digest) ON DELETE CASCADE
);
REVOKE ALL ON ntc_security.media_rights_decisions FROM PUBLIC;
GRANT SELECT, INSERT ON ntc_security.media_rights_decisions TO ntc_cms_poc;

COMMIT;
