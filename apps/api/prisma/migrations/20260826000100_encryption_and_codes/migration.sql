-- ===========================================================================
-- 0006 — key storage, and a race-free code allocator
--
-- Three additions, all of which existed only as intentions before:
--   1. somewhere to keep a wrapped data-encryption key per tenant
--   2. somewhere to keep the platform DEK, for data that is not tenant-owned
--   3. a code allocator that does not derive the next number from COUNT(*)
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Per-tenant DEK (Architecture §11.3)
--
-- The key is stored wrapped — encrypted under the master key, which in
-- production never leaves the KMS. A database dump therefore contains ciphertext
-- and a wrapped key that is useless without the master, which is the entire
-- point of envelope encryption.
-- ---------------------------------------------------------------------------
ALTER TABLE platform.organizations
  ADD COLUMN IF NOT EXISTS encryption_dek BYTEA;

COMMENT ON COLUMN platform.organizations.encryption_dek IS
  'Tenant data-encryption key, wrapped under the master key. Never stored in the clear.';

-- ---------------------------------------------------------------------------
-- 2. Platform DEK
--
-- A user is not tenant-owned: they may belong to a practice and to a business
-- at once, so "which tenant key encrypts their TOTP secret" has no good answer.
-- Their secrets are platform data and get a platform key.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform.platform_keys (
  id          UUID PRIMARY KEY DEFAULT public.uuidv7(),
  purpose     TEXT NOT NULL UNIQUE
              CHECK (purpose IN ('user_secrets', 'system')),
  wrapped_dek BYTEA NOT NULL,
  key_id      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  rotated_at  TIMESTAMPTZ
);

-- Readable and writable by the app, but never by the read-only role: an auditor
-- has no business holding key material.
GRANT SELECT, INSERT, UPDATE ON platform.platform_keys TO vahi_app;
REVOKE ALL ON platform.platform_keys FROM vahi_readonly;

-- ---------------------------------------------------------------------------
-- 3. Master-data code allocation
--
-- Deriving "the next party code" from COUNT(*) is wrong twice over: two
-- concurrent creates read the same count and collide, and archiving a party
-- makes the next one reuse a code that already appears on printed documents.
--
-- Same shape as ledger.allocate_number: a row lock inside the caller's
-- transaction, so concurrent creates serialise and a rollback returns the number.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS masters.code_sequences (
  id          UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id  UUID NOT NULL REFERENCES platform.companies(id),
  entity      TEXT NOT NULL CHECK (entity IN ('party', 'item', 'godown', 'cost_centre')),
  prefix      TEXT NOT NULL DEFAULT '',
  padding     INT  NOT NULL DEFAULT 4,
  next_number BIGINT NOT NULL DEFAULT 1,
  UNIQUE (company_id, entity)
);

ALTER TABLE masters.code_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE masters.code_sequences FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON masters.code_sequences
  USING      (company_id = platform.current_company())
  WITH CHECK (company_id = platform.current_company());

CREATE POLICY tenant_read ON masters.code_sequences
  FOR SELECT TO vahi_readonly
  USING (company_id = platform.current_company());

GRANT SELECT, INSERT, UPDATE, DELETE ON masters.code_sequences TO vahi_app;
GRANT SELECT ON masters.code_sequences TO vahi_readonly;

CREATE OR REPLACE FUNCTION masters.allocate_code(
  p_company UUID,
  p_entity  TEXT,
  p_prefix  TEXT DEFAULT '',
  p_padding INT  DEFAULT 4
) RETURNS TEXT AS $$
DECLARE
  s masters.code_sequences%ROWTYPE;
BEGIN
  SELECT * INTO s
    FROM masters.code_sequences
   WHERE company_id = p_company AND entity = p_entity
   FOR UPDATE;

  IF NOT FOUND THEN
    -- First code for this entity in this company. ON CONFLICT covers the race
    -- where two transactions both find nothing and both try to create it.
    INSERT INTO masters.code_sequences (company_id, entity, prefix, padding, next_number)
         VALUES (p_company, p_entity, p_prefix, p_padding, 1)
    ON CONFLICT (company_id, entity) DO NOTHING;

    SELECT * INTO s
      FROM masters.code_sequences
     WHERE company_id = p_company AND entity = p_entity
     FOR UPDATE;
  END IF;

  UPDATE masters.code_sequences
     SET next_number = next_number + 1
   WHERE id = s.id;

  RETURN s.prefix || lpad(s.next_number::TEXT, s.padding, '0');
END;
$$ LANGUAGE plpgsql;

GRANT EXECUTE ON FUNCTION masters.allocate_code(UUID, TEXT, TEXT, INT) TO vahi_app;
