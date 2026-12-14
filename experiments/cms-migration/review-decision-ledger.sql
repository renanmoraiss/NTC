-- Experimental only. Requires a fresh disposable database and the three dedicated roles.
-- This ledger records editorial review evidence, never an executable authorization.
BEGIN;
CREATE SCHEMA ntc_review AUTHORIZATION ntc_review_owner;
SET LOCAL ROLE ntc_review_owner;
REVOKE ALL ON SCHEMA ntc_review FROM PUBLIC;
CREATE TABLE ntc_review.submissions (
  batch_fingerprint text PRIMARY KEY CHECK (batch_fingerprint ~ '^[a-f0-9]{64}$'),
  submitted_by uuid NOT NULL,
  UNIQUE (batch_fingerprint, submitted_by)
);
CREATE TABLE ntc_review.decisions (
  decision_fingerprint text PRIMARY KEY CHECK (decision_fingerprint ~ '^[a-f0-9]{64}$'),
  batch_fingerprint text NOT NULL,
  submitted_by uuid NOT NULL,
  reviewer uuid NOT NULL CHECK (reviewer <> submitted_by),
  decision text NOT NULL CHECK (decision IN ('approve', 'reject')),
  candidate jsonb NOT NULL CHECK (
    (candidate->'readyForImport' = 'false'::jsonb AND candidate->'authorized' = '0'::jsonb) IS TRUE
  ),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (batch_fingerprint, submitted_by)
    REFERENCES ntc_review.submissions (batch_fingerprint, submitted_by)
);
-- Trusted internal writer only. The database does not authenticate the end user's session.
-- The input fingerprint is computed by the server; it is NOT a signature or a grant.
CREATE FUNCTION ntc_review.record_candidate(p_candidate jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  f text;
  b text;
  reviewer_id uuid;
  proposer_id uuid;
  prior ntc_review.decisions%ROWTYPE;
BEGIN
  IF jsonb_typeof(p_candidate) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid editorial candidate' USING ERRCODE = '22023';
  END IF;
  IF (p_candidate->>'state' = 'decision-candidate'
    AND p_candidate->>'scope' = 'editorial-review-only'
    AND p_candidate->'schemaVersion' = '1'::jsonb
    AND p_candidate->'readyForImport' = 'false'::jsonb
    AND p_candidate->'authorized' = '0'::jsonb
    AND p_candidate->>'decision' IN ('approve', 'reject')
    AND p_candidate->>'decisionFingerprint' ~ '^[a-f0-9]{64}$'
    AND p_candidate->>'batchFingerprint' ~ '^[a-f0-9]{64}$'
    AND p_candidate->'reviewer'->>'role' IN ('administrator', 'editor')
    AND p_candidate->'reviewer'->>'accountId' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
    AND p_candidate->'reviewer'->>'securityVersion' ~ '^[1-9][0-9]{0,18}$'
    AND jsonb_typeof(p_candidate->'selected') = 'array'
    AND jsonb_typeof(p_candidate->'globalBlockers') = 'array') IS NOT TRUE THEN
    RAISE EXCEPTION 'Invalid editorial candidate' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_candidate->'selected') NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid editorial selection' USING ERRCODE = '22023';
  END IF;
  f := p_candidate->>'decisionFingerprint';
  b := p_candidate->>'batchFingerprint';
  reviewer_id := (p_candidate->'reviewer'->>'accountId')::uuid;
  SELECT submitted_by INTO proposer_id FROM ntc_review.submissions WHERE batch_fingerprint = b;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown submission' USING ERRCODE = '22023';
  END IF;
  IF reviewer_id = proposer_id THEN
    RAISE EXCEPTION 'Self review refused' USING ERRCODE = '42501';
  END IF;
  INSERT INTO ntc_review.decisions (decision_fingerprint, batch_fingerprint, submitted_by, reviewer, decision, candidate)
  VALUES (f, b, proposer_id, reviewer_id, p_candidate->>'decision', p_candidate)
  ON CONFLICT (decision_fingerprint) DO NOTHING;
  IF FOUND THEN RETURN 'recorded'; END IF;
  -- In READ COMMITTED the next statement can observe a committed concurrent insert.
  -- A serialization error at a stronger isolation level is not a successful replay.
  SELECT * INTO prior FROM ntc_review.decisions WHERE decision_fingerprint = f;
  IF NOT FOUND OR prior.candidate IS DISTINCT FROM p_candidate
    OR prior.submitted_by IS DISTINCT FROM proposer_id THEN
    RAISE EXCEPTION 'Decision fingerprint conflict' USING ERRCODE = '23505';
  END IF;
  RETURN 'replay';
END;
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA ntc_review FROM PUBLIC, ntc_review_writer, ntc_review_reader;
REVOKE ALL ON FUNCTION ntc_review.record_candidate(jsonb) FROM PUBLIC;
GRANT USAGE ON SCHEMA ntc_review TO ntc_review_writer, ntc_review_reader;
GRANT EXECUTE ON FUNCTION ntc_review.record_candidate(jsonb) TO ntc_review_writer;
GRANT SELECT ON ntc_review.submissions, ntc_review.decisions TO ntc_review_reader;
COMMIT;
