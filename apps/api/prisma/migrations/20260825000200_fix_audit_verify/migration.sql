-- ===========================================================================
-- 0003 — repair platform.verify_audit_chain
--
-- The previous definition declared an OUT column named `found`, which shadows
-- PL/pgSQL's built-in FOUND boolean. Assigning a hash to it raised
-- "invalid input syntax for type boolean" the moment the function actually had
-- a break to report — so chain verification passed on an intact chain and
-- errored on a tampered one, which is precisely backwards.
--
-- Forward-only (TR-6.6): the broken definition stays in history, replaced here.
-- ===========================================================================

DROP FUNCTION IF EXISTS platform.verify_audit_chain(BIGINT);

CREATE OR REPLACE FUNCTION platform.verify_audit_chain(p_from BIGINT DEFAULT 0)
RETURNS TABLE (broken_at BIGINT, expected_hash TEXT, stored_hash TEXT) AS $$
DECLARE
  r RECORD;
  prev TEXT := NULL;
  computed TEXT;
BEGIN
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

    -- Continue from what is stored, not from what we computed, so a single
    -- tampered row is reported once rather than invalidating every row after it.
    prev := r.hash;
  END LOOP;
END;
$$ LANGUAGE plpgsql STABLE;

GRANT EXECUTE ON FUNCTION platform.verify_audit_chain(BIGINT) TO vahi_app, vahi_readonly;
