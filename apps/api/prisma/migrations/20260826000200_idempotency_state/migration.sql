-- ===========================================================================
-- 0007 — idempotency records need an in-flight state
--
-- TR-5.3: a replay within 24 h returns the original response. That only works
-- if a key can be *claimed* before the work starts — otherwise two concurrent
-- requests carrying the same key both find nothing, both post the invoice, and
-- the second one stores its response over the first.
--
-- So a record is inserted as 'pending' before the handler runs and completed
-- afterwards. The unique primary key makes the claim atomic: the loser of the
-- race gets a conflict rather than a second invoice.
-- ===========================================================================

ALTER TABLE platform.idempotency_records
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'completed'
    CHECK (state IN ('pending', 'completed', 'failed'));

-- A pending record has no response yet.
ALTER TABLE platform.idempotency_records
  ALTER COLUMN status_code DROP NOT NULL,
  ALTER COLUMN response_body DROP NOT NULL;

-- Sweeping expired keys is a range scan over this.
CREATE INDEX IF NOT EXISTS ix_idempotency_state
  ON platform.idempotency_records (state, created_at)
  WHERE state = 'pending';

COMMENT ON COLUMN platform.idempotency_records.state IS
  'pending: claimed, handler in flight. completed: response stored, replayable. '
  'failed: handler threw, so the key is released for a genuine retry.';
