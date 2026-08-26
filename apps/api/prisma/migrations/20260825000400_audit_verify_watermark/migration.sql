-- ===========================================================================
-- 0005 — verify_audit_chain must seed its predecessor when starting mid-chain
--
-- The function walks rows with id > p_from and recomputes each hash from the
-- previous one. It started with prev = NULL, which is correct only when p_from
-- is 0. Called with a watermark — which is how incremental nightly verification
-- would run it — the first row's predecessor was treated as absent, its
-- recomputed hash never matched, and the function reported a break that was not
-- there.
--
-- SEC-7.5 makes a chain break a P1 security incident. A verifier that cries
-- wolf on every incremental run is worse than no verifier at all, because the
-- alert gets muted.
-- ===========================================================================

CREATE OR REPLACE FUNCTION platform.verify_audit_chain(p_from BIGINT DEFAULT 0)
RETURNS TABLE (broken_at BIGINT, expected_hash TEXT, stored_hash TEXT) AS $$
DECLARE
  r RECORD;
  prev TEXT;
  computed TEXT;
BEGIN
  -- Start from the actual predecessor, so a partial verification is anchored to
  -- the chain rather than floating free.
  SELECT hash INTO prev
    FROM platform.audit_log
   WHERE id <= p_from
   ORDER BY id DESC
   LIMIT 1;

  FOR r IN SELECT * FROM platform.audit_log WHERE id > p_from ORDER BY id LOOP
    computed := encode(
      digest(
        coalesce(prev, '') || '|' ||
        coalesce(r.company_id::TEXT, '') || '|' ||
        coalesce(r.actor_id::TEXT, '') || '|' ||
        r.action || '|' || r.entity_type || '|' ||
        coalesce(r.entity_id, '') || '|' ||
        coalesce(r.before::TEXT, '') || '|' ||
        coalesce(r.after::TEXT, '') || '|' ||
        r.occurred_at::TEXT,
        'sha256'),
      'hex');

    IF computed <> r.hash THEN
      broken_at := r.id;
      expected_hash := computed;
      stored_hash := r.hash;
      RETURN NEXT;
    END IF;

    -- Continue from what is stored, not from what we computed, so one tampered
    -- row is reported once rather than invalidating everything after it.
    prev := r.hash;
  END LOOP;
END;
$$ LANGUAGE plpgsql STABLE;

GRANT EXECUTE ON FUNCTION platform.verify_audit_chain(BIGINT) TO vahi_app, vahi_readonly;
