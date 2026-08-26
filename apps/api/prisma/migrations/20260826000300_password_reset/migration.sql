-- ===========================================================================
-- 0008 — password reset
--
-- Reuses platform.otp_challenges rather than adding a table: the shape is
-- already exactly right — a hashed subject, a hashed code, an attempt counter,
-- an expiry and a consumed marker. A second table would duplicate all of it and
-- give us two places to get the "single use" rule wrong.
-- ===========================================================================

ALTER TABLE platform.otp_challenges
  DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;

ALTER TABLE platform.otp_challenges
  ADD CONSTRAINT otp_challenges_purpose_check
  CHECK (purpose IN ('login', 'verify_phone', 'verify_email', 'step_up', 'reset_password'));

-- Reset tokens are long random strings rather than six digits, so the lookup is
-- by the token's own hash and needs its own index.
CREATE INDEX IF NOT EXISTS ix_otp_code_hash
  ON platform.otp_challenges (code_hash)
  WHERE consumed_at IS NULL;

COMMENT ON TABLE platform.otp_challenges IS
  'Short-lived challenges: login OTP, contact verification, step-up, and '
  'password reset. Codes are stored hashed and are single use.';
