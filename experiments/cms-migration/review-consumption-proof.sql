-- Experimental extension of review-decision-ledger.sql. Synthetic authority only.
-- A receipt is not an import grant and cannot cause a CMS write.
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT IN ('ntc_review_consume_poc', 'ntc_review_reject_poc')
    OR current_user <> 'postgres' OR session_user <> 'postgres'
    OR inet_server_addr() IS NOT NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba
      WHERE d.datname = current_database() AND r.rolname = 'ntc_review_owner'
        AND NOT r.rolcanlogin AND NOT r.rolsuper
        AND shobj_description(d.oid, 'pg_database') = 'ntc-review-consumption-disposable-v1'
    ) THEN
    RAISE EXCEPTION 'Disposable proof database required';
  END IF;
END;
$guard$;
SET LOCAL ROLE ntc_review_owner;
CREATE TABLE ntc_review.proof_accounts (
  id uuid PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('administrator', 'editor', 'author')),
  status text NOT NULL CHECK (status IN ('active', 'suspended')),
  security_version bigint NOT NULL CHECK (security_version > 0)
);
CREATE TABLE ntc_review.proof_sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES ntc_review.proof_accounts(id),
  security_version bigint NOT NULL CHECK (security_version > 0),
  assurance text NOT NULL CHECK (assurance IN ('mfa', 'password')),
  revoked_at timestamptz,
  absolute_expires_at timestamptz NOT NULL,
  idle_expires_at timestamptz NOT NULL
);
CREATE TABLE ntc_review.proof_review_sessions (
  decision_fingerprint text PRIMARY KEY REFERENCES ntc_review.decisions(decision_fingerprint),
  session_id uuid NOT NULL REFERENCES ntc_review.proof_sessions(id)
);
CREATE TABLE ntc_review.proof_receipts (
  batch_fingerprint text PRIMARY KEY REFERENCES ntc_review.submissions(batch_fingerprint),
  decision_fingerprint text UNIQUE NOT NULL REFERENCES ntc_review.decisions(decision_fingerprint),
  executor uuid NOT NULL REFERENCES ntc_review.proof_accounts(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  authorized integer NOT NULL DEFAULT 0 CHECK (authorized = 0)
);
-- Serialize new review events and attempted consumption on the same immutable submission.
-- READ COMMITTED is mandatory for this particular experimental lock/read protocol.
CREATE FUNCTION ntc_review.proof_lock_submission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Unsupported proof isolation' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM ntc_review.submissions WHERE batch_fingerprint = NEW.batch_fingerprint FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown proof submission' USING ERRCODE = '22023'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER proof_serialize_decisions BEFORE INSERT ON ntc_review.decisions
FOR EACH ROW EXECUTE FUNCTION ntc_review.proof_lock_submission();

CREATE FUNCTION ntc_review.consume_synthetic_review(p_batch text, p_decision text, p_executor_session uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  d ntc_review.decisions%ROWTYPE;
  rs ntc_review.proof_sessions%ROWTYPE;
  es ntc_review.proof_sessions%ROWTYPE;
  ra ntc_review.proof_accounts%ROWTYPE;
  ea ntc_review.proof_accounts%ROWTYPE;
  review_session uuid;
  executor_id uuid;
  checked_at timestamptz;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed'
    OR p_batch IS NULL OR p_batch !~ '^[a-f0-9]{64}$'
    OR p_decision IS NULL OR p_decision !~ '^[a-f0-9]{64}$'
    OR p_executor_session IS NULL THEN
    RAISE EXCEPTION 'Invalid proof request' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM ntc_review.submissions WHERE batch_fingerprint = p_batch FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown proof submission' USING ERRCODE = '22023'; END IF;
  SELECT * INTO d FROM ntc_review.decisions WHERE decision_fingerprint = p_decision AND batch_fingerprint = p_batch;
  IF NOT FOUND OR d.decision <> 'approve' THEN
    RAISE EXCEPTION 'Approval unavailable' USING ERRCODE = '42501';
  END IF;
  -- Deliberately conservative: any recorded rejection of this exact batch vetoes consumption.
  IF EXISTS (SELECT 1 FROM ntc_review.decisions WHERE batch_fingerprint = p_batch AND decision = 'reject') THEN
    RAISE EXCEPTION 'Rejected batch' USING ERRCODE = '42501';
  END IF;
  SELECT session_id INTO review_session FROM ntc_review.proof_review_sessions WHERE decision_fingerprint = p_decision;
  SELECT account_id INTO executor_id FROM ntc_review.proof_sessions WHERE id = p_executor_session;
  IF review_session IS NULL OR executor_id IS NULL OR executor_id IN (d.reviewer, d.submitted_by) THEN
    RAISE EXCEPTION 'Proof segregation refused' USING ERRCODE = '42501';
  END IF;
  -- Account then session locks, ordered by UUID. Re-read all fields after waits.
  PERFORM 1 FROM ntc_review.proof_accounts WHERE id IN (d.reviewer, executor_id) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM ntc_review.proof_sessions WHERE id IN (review_session, p_executor_session) ORDER BY id FOR UPDATE;
  SELECT * INTO ra FROM ntc_review.proof_accounts WHERE id = d.reviewer;
  SELECT * INTO ea FROM ntc_review.proof_accounts WHERE id = executor_id;
  SELECT * INTO rs FROM ntc_review.proof_sessions WHERE id = review_session;
  SELECT * INTO es FROM ntc_review.proof_sessions WHERE id = p_executor_session;
  checked_at := clock_timestamp();
  IF (ra.id = d.reviewer AND ra.status = 'active' AND ra.role IN ('editor', 'administrator')
      AND ra.role = d.candidate->'reviewer'->>'role'
      AND ra.security_version::text = d.candidate->'reviewer'->>'securityVersion'
      AND ea.id = executor_id AND ea.status = 'active' AND ea.role = 'administrator'
      AND rs.account_id = ra.id AND es.account_id = ea.id
      AND rs.security_version = ra.security_version AND es.security_version = ea.security_version
      AND rs.assurance = 'mfa' AND es.assurance = 'mfa'
      AND rs.revoked_at IS NULL AND es.revoked_at IS NULL
      AND rs.absolute_expires_at > checked_at AND rs.idle_expires_at > checked_at
      AND es.absolute_expires_at > checked_at AND es.idle_expires_at > checked_at
      AND checked_at >= d.recorded_at AND checked_at < d.recorded_at + interval '10 minutes') IS NOT TRUE THEN
    RAISE EXCEPTION 'Proof authority unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO ntc_review.proof_receipts(batch_fingerprint, decision_fingerprint, executor)
  VALUES (p_batch, p_decision, executor_id) ON CONFLICT (batch_fingerprint) DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proof already consumed' USING ERRCODE = '23514'; END IF;
  RETURN 'synthetic-receipt';
END;
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA ntc_review FROM PUBLIC, ntc_review_writer, ntc_review_reader, ntc_review_executor;
GRANT SELECT ON ntc_review.submissions, ntc_review.decisions, ntc_review.proof_receipts TO ntc_review_reader;
REVOKE ALL ON FUNCTION ntc_review.proof_lock_submission() FROM PUBLIC;
REVOKE ALL ON FUNCTION ntc_review.consume_synthetic_review(text,text,uuid) FROM PUBLIC;
-- Separate trusted service login, not an end-user login or authenticator.
GRANT USAGE ON SCHEMA ntc_review TO ntc_review_executor;
GRANT EXECUTE ON FUNCTION ntc_review.consume_synthetic_review(text,text,uuid) TO ntc_review_executor;
COMMIT;
