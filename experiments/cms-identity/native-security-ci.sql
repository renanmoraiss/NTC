BEGIN;

DO $ntc_security_fixture$
BEGIN
  IF current_database() <> 'ntc_cms_poc' OR current_user <> 'postgres'
    OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.users_sessions)
  THEN
    RAISE EXCEPTION 'Fixture de segurança fora do ambiente esperado.';
  END IF;
END
$ntc_security_fixture$;

CREATE SCHEMA ntc_security AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA ntc_security FROM PUBLIC;
GRANT USAGE ON SCHEMA ntc_security TO ntc_cms_poc;

CREATE TABLE ntc_security.events (
  id uuid PRIMARY KEY,
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  action varchar(24) NOT NULL CHECK (action IN (
    'login', 'logout', 'enroll', 'activate', 'verify', 'recover', 'regenerate',
    'authorize', 'revoke-others', 'account.role', 'account.status', 'draft.create', 'draft.update',
    'draft.restore', 'draft.submit', 'review.approve', 'review.reject', 'review.return', 'media.ingest',
    'draft.repair', 'content.publish', 'content.unpublish', 'media.authorize', 'media.revoke', 'http.denial', 'http.error', 'limit.origin', 'limit.account'
  )),
  outcome varchar(8) NOT NULL CHECK (outcome IN ('accepted', 'denied', 'error')),
  actor_id integer CHECK (actor_id > 0),
  target_id integer CHECK (target_id > 0)
);
REVOKE ALL ON ntc_security.events FROM PUBLIC;
GRANT INSERT (id, action, outcome, actor_id, target_id) ON ntc_security.events TO ntc_cms_poc;

-- Injeção de falha exclusivamente na fixture CI: nunca integrar ao runtime.
CREATE FUNCTION ntc_security.reject_test_event() RETURNS trigger LANGUAGE plpgsql AS $audit_probe$
BEGIN
  IF current_setting('ntc.audit_probe_failure', true) = 'on' THEN
    RAISE EXCEPTION 'Falha sintética de auditoria';
  END IF;
  RETURN NEW;
END;
$audit_probe$;
CREATE TRIGGER ntc_audit_test BEFORE INSERT ON ntc_security.events
  FOR EACH ROW EXECUTE FUNCTION ntc_security.reject_test_event();

CREATE TABLE ntc_security.admission (
  scope varchar(72) PRIMARY KEY CHECK (scope = 'loopback' OR scope ~ '^account:[0-9a-f]{64}$'),
  window_id bigint NOT NULL CHECK (window_id >= 0),
  hits integer NOT NULL CHECK (hits BETWEEN 1 AND 300)
);
REVOKE ALL ON ntc_security.admission FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON ntc_security.admission TO ntc_cms_poc;

COMMIT;
