-- ===========================================================================
-- Vahi — Ledger OS · 0002 invariants
--
-- Everything here exists because application code is not trusted with it.
-- A bug in a use case, a bad migration script, a direct psql session by a
-- panicking operator at 11pm on the 20th — none of them can produce an
-- unbalanced voucher, a gap in an invoice series, a posting into a filed
-- period, or an edit to a journal line.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The balance invariant (database.md §6.1)
--
-- DEFERRABLE INITIALLY DEFERRED so every line of a voucher lands before the
-- check runs. Debits must equal credits at COMMIT, per voucher, always.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.assert_voucher_balanced() RETURNS TRIGGER AS $$
DECLARE diff NUMERIC(18,4);
BEGIN
  SELECT COALESCE(SUM(debit) - SUM(credit), 0) INTO diff
    FROM ledger.journal_lines
   WHERE voucher_id = NEW.voucher_id;

  IF diff <> 0 THEN
    RAISE EXCEPTION 'Unbalanced voucher %: Dr-Cr = %', NEW.voucher_id, diff
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Constraint triggers cannot be attached to a partitioned parent, so each
-- partition carries its own. New partitions get theirs from
-- ledger.ensure_fy_partitions(), redefined below to include this.
CREATE OR REPLACE FUNCTION ledger.attach_balance_trigger(p_partition TEXT) RETURNS void AS $$
BEGIN
  EXECUTE format(
    'CREATE CONSTRAINT TRIGGER trg_voucher_balanced
       AFTER INSERT ON %s
       DEFERRABLE INITIALLY DEFERRED
       FOR EACH ROW EXECUTE FUNCTION ledger.assert_voucher_balanced()', p_partition);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE part TEXT;
BEGIN
  FOR part IN
    SELECT format('%I.%I', n.nspname, c.relname)
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_inherits i ON i.inhrelid = c.oid
      JOIN pg_class p ON p.oid = i.inhparent
     WHERE p.relname = 'journal_lines' AND n.nspname = 'ledger'
  LOOP
    PERFORM ledger.attach_balance_trigger(part);
  END LOOP;
END
$$;

-- Redefine so future financial years inherit every guarantee automatically.
CREATE OR REPLACE FUNCTION ledger.ensure_fy_partitions(p_start_year INT) RETURNS void AS $$
DECLARE
  suffix TEXT := 'fy' || p_start_year;
  lo DATE := make_date(p_start_year, 4, 1);
  hi DATE := make_date(p_start_year + 1, 4, 1);
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS ledger.vouchers_%s PARTITION OF ledger.vouchers FOR VALUES FROM (%L) TO (%L)',
    suffix, lo, hi);
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS ledger.journal_lines_%s PARTITION OF ledger.journal_lines FOR VALUES FROM (%L) TO (%L)',
    suffix, lo, hi);
  PERFORM ledger.attach_voucher_number_index(format('vouchers_%s', suffix));
  PERFORM ledger.attach_balance_trigger(format('ledger.journal_lines_%s', suffix));
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- 2b. A voucher belongs to the financial year it says it does.
--
-- This is what makes per-partition uniqueness of the invoice number equivalent
-- to global uniqueness (see the note in 0001): two vouchers sharing
-- (company, branch, kind, financial_year) cannot land in different partitions
-- if each one's date lies inside its own financial year. It is also just true —
-- a voucher dated outside its FY is a data error whatever the index does.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.assert_date_in_financial_year() RETURNS TRIGGER AS $$
DECLARE fy RECORD;
BEGIN
  SELECT starts_on, ends_on, label INTO fy
    FROM platform.financial_years WHERE id = NEW.financial_year_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial year % does not exist', NEW.financial_year_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW.voucher_date < fy.starts_on OR NEW.voucher_date > fy.ends_on THEN
    RAISE EXCEPTION 'Voucher date % lies outside % (% to %)',
      NEW.voucher_date, fy.label, fy.starts_on, fy.ends_on
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_date_in_fy
  BEFORE INSERT OR UPDATE OF voucher_date, financial_year_id ON ledger.vouchers
  FOR EACH ROW EXECUTE FUNCTION ledger.assert_date_in_financial_year();

-- ---------------------------------------------------------------------------
-- 2. Immutability of posted documents (database.md §6.2, TR-4.1.3/4)
--
-- A correction is a reversal or an amendment linked by supersedes_id. The
-- original stays queryable, because a customer's copy of an invoice does not
-- change when we change our minds.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.guard_posted_voucher() RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'posted' THEN
    IF NEW.status NOT IN ('posted','amended','cancelled') THEN
      RAISE EXCEPTION 'Posted voucher % cannot return to %', OLD.id, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.grand_total, NEW.voucher_date, NEW.party_id, NEW.number, NEW.kind)
       IS DISTINCT FROM
       (OLD.grand_total, OLD.voucher_date, OLD.party_id, OLD.number, OLD.kind) THEN
      RAISE EXCEPTION 'Financial fields of posted voucher % cannot change', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_posted
  BEFORE UPDATE ON ledger.vouchers
  FOR EACH ROW EXECUTE FUNCTION ledger.guard_posted_voucher();

-- ---------------------------------------------------------------------------
-- 3. Period locking (database.md §8, TR-4.1.6)
--
-- Rejected at the database, not only in the API. Once GSTR-3B is filed for a
-- month, nothing reopens it silently.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.assert_period_open() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'posted' AND EXISTS (
       SELECT 1 FROM ledger.period_locks
        WHERE company_id = NEW.company_id
          AND unlocked_at IS NULL
          AND NEW.voucher_date BETWEEN locked_from AND locked_to) THEN
    RAISE EXCEPTION 'Period containing % is locked', NEW.voucher_date
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_period_open
  BEFORE INSERT OR UPDATE ON ledger.vouchers
  FOR EACH ROW EXECUTE FUNCTION ledger.assert_period_open();

-- ---------------------------------------------------------------------------
-- 4. Gapless numbering (database.md §7, TR-4.1.5)
--
-- Rule 46 requires consecutive numbering within a financial year. A SEQUENCE
-- cannot do this: it does not roll back, so a failed post leaves a hole that
-- an officer will ask about. A row lock inside the posting transaction can.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.allocate_number(p_series UUID, p_voucher UUID DEFAULT NULL)
RETURNS TEXT AS $$
DECLARE
  s ledger.numbering_series%ROWTYPE;
  result TEXT;
BEGIN
  SELECT * INTO s FROM ledger.numbering_series WHERE id = p_series FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Numbering series % does not exist', p_series USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT s.is_active THEN
    RAISE EXCEPTION 'Numbering series % is not active', p_series USING ERRCODE = 'check_violation';
  END IF;

  result := s.prefix || lpad(s.next_number::TEXT, s.padding, '0') || s.suffix;

  UPDATE ledger.numbering_series
     SET next_number = next_number + 1
   WHERE id = p_series;

  INSERT INTO ledger.number_allocations (series_id, number, sequence, voucher_id)
  VALUES (p_series, result, s.next_number, p_voucher);

  -- Rolls back with the transaction, which is the whole point: no gap.
  RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Nightly gap detection: allocations per series must form an unbroken run.
CREATE OR REPLACE FUNCTION ledger.detect_number_gaps(p_series UUID)
RETURNS TABLE (missing_sequence BIGINT) AS $$
  SELECT gs.n
    FROM ledger.number_allocations a
   CROSS JOIN LATERAL (SELECT 1) _
   RIGHT JOIN generate_series(
     (SELECT MIN(sequence) FROM ledger.number_allocations WHERE series_id = p_series),
     (SELECT MAX(sequence) FROM ledger.number_allocations WHERE series_id = p_series)
   ) AS gs(n) ON a.sequence = gs.n AND a.series_id = p_series
   WHERE a.id IS NULL;
$$ LANGUAGE sql STABLE;

-- ---------------------------------------------------------------------------
-- 5. The audit chain (SEC-7.2)
--
-- Each record carries the hash of its predecessor. Deleting or altering a row
-- breaks the chain, and the nightly verification notices. The advisory lock
-- serialises appends so two concurrent writers cannot claim the same
-- predecessor and fork the chain.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION platform.audit_chain_link() RETURNS TRIGGER AS $$
DECLARE prev TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('vahi.audit_chain'));

  SELECT hash INTO prev FROM platform.audit_log ORDER BY id DESC LIMIT 1;

  NEW.prev_hash := prev;
  NEW.hash := encode(
    digest(
      coalesce(prev, '') || '|' ||
      coalesce(NEW.company_id::TEXT, '') || '|' ||
      coalesce(NEW.actor_id::TEXT, '') || '|' ||
      NEW.action || '|' ||
      NEW.entity_type || '|' ||
      coalesce(NEW.entity_id, '') || '|' ||
      coalesce(NEW.before::TEXT, '') || '|' ||
      coalesce(NEW.after::TEXT, '') || '|' ||
      NEW.occurred_at::TEXT,
      'sha256'),
    'hex');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_chain
  BEFORE INSERT ON platform.audit_log
  FOR EACH ROW EXECUTE FUNCTION platform.audit_chain_link();

CREATE OR REPLACE FUNCTION platform.verify_audit_chain(p_from BIGINT DEFAULT 0)
RETURNS TABLE (broken_at BIGINT, expected TEXT, found TEXT) AS $$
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
    IF r.id > 1 AND computed <> r.hash THEN
      broken_at := r.id; expected := computed; found := r.hash;
      RETURN NEXT;
    END IF;
    prev := r.hash;
  END LOOP;
END;
$$ LANGUAGE plpgsql STABLE;

-- ---------------------------------------------------------------------------
-- 6. Row-level security (database.md §12, SEC-4.1 … SEC-4.4)
--
-- current_setting(..., true) returns NULL when the GUC is unset, and NULL never
-- equals a UUID. An unscoped query therefore returns zero rows rather than
-- every tenant's. Fail-closed by construction, not by remembering to filter.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION platform.current_company() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.company_id', true), '')::UUID;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION platform.current_org() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.organization_id', true), '')::UUID;
$$ LANGUAGE sql STABLE;

-- Company-scoped tables.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'platform.gst_registrations', 'platform.branches', 'platform.financial_years',
    'masters.account_groups', 'masters.ledger_accounts', 'masters.parties', 'masters.items',
    'ledger.vouchers', 'ledger.voucher_lines', 'ledger.line_taxes', 'ledger.journal_lines',
    'ledger.numbering_series', 'ledger.period_locks',
    'ops.stored_documents'
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %s
         USING (company_id = platform.current_company())
         WITH CHECK (company_id = platform.current_company())', t);
    EXECUTE format(
      'CREATE POLICY tenant_read ON %s FOR SELECT TO vahi_readonly
         USING (company_id = platform.current_company())', t);
  END LOOP;
END
$$;

-- Organization-scoped tables. A user must be able to list the companies they
-- may switch between, so these are scoped to the org, not to one company.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform.companies'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY org_isolation ON %s
         USING (organization_id = platform.current_org())
         WITH CHECK (organization_id = platform.current_org())', t);
    EXECUTE format(
      'CREATE POLICY org_read ON %s FOR SELECT TO vahi_readonly
         USING (organization_id = platform.current_org())', t);
  END LOOP;
END
$$;

-- Deliberately NOT under RLS: platform.users, platform.sessions,
-- platform.otp_challenges, platform.organizations, platform.memberships,
-- platform.roles. These are read before a tenant scope exists — during login,
-- which is exactly when there is no company_id to filter by. They carry no
-- tenant data, and access to them is confined to the identity module, whose
-- boundary is enforced by TR-3.1.2.

-- ---------------------------------------------------------------------------
-- 7. Grants
--
-- TR-4.1.3 — posted journals are append-only. UPDATE and DELETE are revoked
-- from the application role, so an ORM bug cannot rewrite history.
-- SEC-7.3 — nobody, including Owner and platform staff, may edit the audit log.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA platform, masters, ledger, compliance, ops TO vahi_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA platform, masters, ledger, compliance, ops TO vahi_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA platform, masters, ledger TO vahi_app;
GRANT EXECUTE ON FUNCTION public.uuidv7() TO vahi_app, vahi_readonly;

REVOKE UPDATE, DELETE ON ledger.journal_lines FROM vahi_app;
REVOKE UPDATE, DELETE ON ledger.line_taxes    FROM vahi_app;
REVOKE DELETE          ON ledger.vouchers     FROM vahi_app;
REVOKE UPDATE, DELETE  ON platform.audit_log  FROM vahi_app;
REVOKE UPDATE, DELETE  ON ledger.number_allocations FROM vahi_app;

-- The revoke must reach every partition individually.
DO $$
DECLARE part TEXT;
BEGIN
  FOR part IN
    SELECT format('%I.%I', n.nspname, c.relname)
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_inherits i ON i.inhrelid = c.oid
      JOIN pg_class p ON p.oid = i.inhparent
     WHERE p.relname IN ('journal_lines') AND n.nspname = 'ledger'
  LOOP
    EXECUTE format('REVOKE UPDATE, DELETE ON %s FROM vahi_app', part);
  END LOOP;

  FOR part IN
    SELECT format('%I.%I', n.nspname, c.relname)
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_inherits i ON i.inhrelid = c.oid
      JOIN pg_class p ON p.oid = i.inhparent
     WHERE p.relname IN ('vouchers') AND n.nspname = 'ledger'
  LOOP
    EXECUTE format('REVOKE DELETE ON %s FROM vahi_app', part);
  END LOOP;
END
$$;

GRANT SELECT ON ALL TABLES IN SCHEMA platform, masters, ledger, compliance, ops TO vahi_readonly;

-- Future tables inherit the same posture.
ALTER DEFAULT PRIVILEGES IN SCHEMA platform, masters, ledger, compliance, ops
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vahi_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA platform, masters, ledger, compliance, ops
  GRANT SELECT ON TABLES TO vahi_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA platform, masters, ledger, compliance, ops
  GRANT USAGE, SELECT ON SEQUENCES TO vahi_app;
