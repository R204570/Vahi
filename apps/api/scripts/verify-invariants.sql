-- ===========================================================================
-- Proof, not documentation.
--
-- Each block below attempts something the database is supposed to refuse. If
-- any of them succeeds, the guarantee is not real and this script says so.
-- Run: psql -U postgres -d vahi -v ON_ERROR_STOP=0 -f verify-invariants.sql
-- ===========================================================================
\set QUIET on
\pset pager off
\timing off

CREATE TEMP TABLE results (check_name TEXT, outcome TEXT);

-- --- Fixtures --------------------------------------------------------------
DO $$
DECLARE
  v_org UUID; v_co UUID; v_fy UUID; v_grp UUID; v_cash UUID; v_sales UUID; v_series UUID;
BEGIN
  INSERT INTO platform.organizations (legal_name, encryption_key_id)
    VALUES ('Invariant Test Org', 'local/test') RETURNING id INTO v_org;

  INSERT INTO platform.companies (organization_id, legal_name, entity_type, books_begin_on)
    VALUES (v_org, 'Invariant Test Co', 'private_limited', '2025-04-01') RETURNING id INTO v_co;

  INSERT INTO platform.financial_years (company_id, label, starts_on, ends_on)
    VALUES (v_co, 'FY 2025-26', '2025-04-01', '2026-03-31') RETURNING id INTO v_fy;

  INSERT INTO masters.account_groups (company_id, name, nature)
    VALUES (v_co, 'Test Group', 'asset') RETURNING id INTO v_grp;

  INSERT INTO masters.ledger_accounts (company_id, group_id, code, name, account_kind)
    VALUES (v_co, v_grp, 'CASH', 'Cash', 'cash') RETURNING id INTO v_cash;
  INSERT INTO masters.ledger_accounts (company_id, group_id, code, name, account_kind)
    VALUES (v_co, v_grp, 'SALES', 'Sales', 'general') RETURNING id INTO v_sales;

  INSERT INTO ledger.numbering_series (company_id, kind, financial_year_id, prefix, padding)
    VALUES (v_co, 'sales_invoice', v_fy, 'TEST/', 4) RETURNING id INTO v_series;

  CREATE TEMP TABLE fixture AS
    SELECT v_org AS org, v_co AS co, v_fy AS fy, v_cash AS cash, v_sales AS sales, v_series AS series;
END $$;

-- --- 1. An unbalanced voucher must be impossible ---------------------------
DO $$
DECLARE v UUID; f RECORD;
BEGIN
  SELECT * INTO f FROM fixture;
  BEGIN
    INSERT INTO ledger.vouchers (company_id, financial_year_id, kind, status, number,
                                 voucher_date, posted_at, created_by, grand_total)
      VALUES (f.co, f.fy, 'journal', 'posted', 'UNBAL-1', '2025-06-01', now(), f.co, 100)
      RETURNING id INTO v;
    -- 100 debit, 60 credit: off by 40.
    INSERT INTO ledger.journal_lines (company_id, voucher_id, voucher_date, line_no, account_id, debit)
      VALUES (f.co, v, '2025-06-01', 1, f.cash, 100);
    INSERT INTO ledger.journal_lines (company_id, voucher_id, voucher_date, line_no, account_id, credit)
      VALUES (f.co, v, '2025-06-01', 2, f.sales, 60);
    -- The balance trigger is DEFERRABLE INITIALLY DEFERRED, so it would
    -- normally fire at COMMIT — outside this handler, where it would abort the
    -- whole script instead of being reported. Forcing it to run now is how the
    -- test observes it. Production keeps the deferral: every line of a voucher
    -- must land before the sum is meaningful.
    SET CONSTRAINTS ALL IMMEDIATE;
    INSERT INTO results VALUES ('unbalanced voucher rejected', 'FAIL — it was accepted');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('unbalanced voucher rejected', 'pass — ' || SQLERRM);
  END;
END $$;

-- --- 2. A balanced voucher must be accepted --------------------------------
DO $$
DECLARE v UUID; f RECORD;
BEGIN
  SELECT * INTO f FROM fixture;
  BEGIN
    INSERT INTO ledger.vouchers (company_id, financial_year_id, kind, status, number,
                                 voucher_date, posted_at, created_by, grand_total)
      VALUES (f.co, f.fy, 'journal', 'posted', 'BAL-1', '2025-06-02', now(), f.co, 100)
      RETURNING id INTO v;
    INSERT INTO ledger.journal_lines (company_id, voucher_id, voucher_date, line_no, account_id, debit)
      VALUES (f.co, v, '2025-06-02', 1, f.cash, 100);
    INSERT INTO ledger.journal_lines (company_id, voucher_id, voucher_date, line_no, account_id, credit)
      VALUES (f.co, v, '2025-06-02', 2, f.sales, 100);
    INSERT INTO results VALUES ('balanced voucher accepted', 'pass');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('balanced voucher accepted', 'FAIL — ' || SQLERRM);
  END;
END $$;

-- --- 3. A posted voucher's financial fields must be frozen -----------------
DO $$
DECLARE f RECORD; n INT;
BEGIN
  SELECT * INTO f FROM fixture;
  BEGIN
    UPDATE ledger.vouchers SET grand_total = 999999
      WHERE company_id = f.co AND number = 'BAL-1';
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO results VALUES ('posted voucher immutable',
      CASE WHEN n > 0 THEN 'FAIL — the total was rewritten' ELSE 'pass — no row matched' END);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('posted voucher immutable', 'pass — ' || SQLERRM);
  END;
END $$;

-- --- 4. Posting into a locked period must be refused ------------------------
DO $$
DECLARE f RECORD; v UUID;
BEGIN
  SELECT * INTO f FROM fixture;
  INSERT INTO ledger.period_locks (company_id, locked_from, locked_to, reason, locked_by)
    VALUES (f.co, '2025-04-01', '2025-04-30', 'GSTR-3B filed', f.co);
  BEGIN
    INSERT INTO ledger.vouchers (company_id, financial_year_id, kind, status, number,
                                 voucher_date, posted_at, created_by)
      VALUES (f.co, f.fy, 'journal', 'posted', 'LOCKED-1', '2025-04-15', now(), f.co)
      RETURNING id INTO v;
    INSERT INTO results VALUES ('locked period rejects posting', 'FAIL — it posted anyway');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('locked period rejects posting', 'pass — ' || SQLERRM);
  END;
END $$;

-- --- 5. A voucher dated outside its financial year must be refused ---------
DO $$
DECLARE f RECORD; v UUID;
BEGIN
  SELECT * INTO f FROM fixture;
  BEGIN
    INSERT INTO ledger.vouchers (company_id, financial_year_id, kind, status,
                                 voucher_date, created_by)
      VALUES (f.co, f.fy, 'journal', 'draft', '2027-08-01', f.co)
      RETURNING id INTO v;
    INSERT INTO results VALUES ('voucher date must lie inside its FY', 'FAIL — accepted');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('voucher date must lie inside its FY', 'pass — ' || SQLERRM);
  END;
END $$;

-- --- 6. Duplicate invoice numbers must collide -----------------------------
DO $$
DECLARE f RECORD; v UUID;
BEGIN
  SELECT * INTO f FROM fixture;
  BEGIN
    INSERT INTO ledger.vouchers (company_id, financial_year_id, kind, status, number,
                                 voucher_date, posted_at, created_by)
      VALUES (f.co, f.fy, 'journal', 'posted', 'BAL-1', '2025-09-09', now(), f.co)
      RETURNING id INTO v;
    INSERT INTO results VALUES ('duplicate voucher number rejected', 'FAIL — duplicate accepted');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('duplicate voucher number rejected', 'pass — ' || SQLERRM);
  END;
END $$;

-- --- 7. Numbering must be gapless across a rolled-back post ----------------
DO $$
DECLARE f RECORD; a TEXT; b TEXT; c TEXT;
BEGIN
  SELECT * INTO f FROM fixture;
  a := ledger.allocate_number(f.series);
  BEGIN
    b := ledger.allocate_number(f.series);
    RAISE EXCEPTION 'simulated posting failure';
  EXCEPTION WHEN OTHERS THEN
    NULL;  -- the savepoint unwinds, taking the allocation with it
  END;
  c := ledger.allocate_number(f.series);
  INSERT INTO results VALUES (
    'numbering is gapless after a failed post',
    CASE WHEN a = 'TEST/0001' AND c = 'TEST/0002'
         THEN 'pass — reused ' || c || ' after ' || a
         ELSE 'FAIL — got ' || a || ' then ' || c END);
END $$;

-- --- 8. A journal line must be one-sided -----------------------------------
DO $$
DECLARE f RECORD; v UUID;
BEGIN
  SELECT * INTO f FROM fixture;
  SELECT id INTO v FROM ledger.vouchers WHERE company_id = f.co AND number = 'BAL-1';
  BEGIN
    INSERT INTO ledger.journal_lines (company_id, voucher_id, voucher_date, line_no,
                                      account_id, debit, credit)
      VALUES (f.co, v, '2025-06-02', 9, f.cash, 50, 50);
    INSERT INTO results VALUES ('journal line is one-sided', 'FAIL — both sides accepted');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('journal line is one-sided', 'pass — ' || SQLERRM);
  END;
END $$;

-- --- 9. The audit chain must link and verify -------------------------------
-- Verification is scoped to the rows this run appends. Test 10 tampers on
-- purpose and leaves the row broken, so an unscoped check would fail on every
-- run after the first — and would be reporting last week's test, not today's.
DO $$
DECLARE f RECORD; breaks INT; watermark BIGINT;
BEGIN
  SELECT * INTO f FROM fixture;
  SELECT COALESCE(MAX(id), 0) INTO watermark FROM platform.audit_log;
  CREATE TEMP TABLE IF NOT EXISTS audit_watermark AS SELECT watermark AS id;
  UPDATE audit_watermark SET id = watermark;

  INSERT INTO platform.audit_log (company_id, actor_id, action, entity_type, entity_id, after)
    VALUES (f.co, f.co, 'invoice:post', 'voucher', 'x1', '{"total":"100"}');
  INSERT INTO platform.audit_log (company_id, actor_id, action, entity_type, entity_id, after)
    VALUES (f.co, f.co, 'invoice:post', 'voucher', 'x2', '{"total":"200"}');
  INSERT INTO platform.audit_log (company_id, actor_id, action, entity_type, entity_id, after)
    VALUES (f.co, f.co, 'invoice:post', 'voucher', 'x3', '{"total":"300"}');

  SELECT count(*) INTO breaks FROM platform.verify_audit_chain(watermark);
  INSERT INTO results VALUES ('audit chain verifies',
    CASE WHEN breaks = 0 THEN 'pass — chain intact' ELSE 'FAIL — ' || breaks || ' break(s)' END);
END $$;

-- --- 10. Tampering with an audit record must break the chain ---------------
DO $$
DECLARE breaks INT; watermark BIGINT;
BEGIN
  SELECT id INTO watermark FROM audit_watermark;
  UPDATE platform.audit_log SET after = '{"total":"999999"}'
    WHERE entity_id = 'x2' AND id > watermark;
  SELECT count(*) INTO breaks FROM platform.verify_audit_chain(watermark);
  INSERT INTO results VALUES ('audit tampering is detected',
    CASE WHEN breaks > 0 THEN 'pass — ' || breaks || ' break(s) reported'
         ELSE 'FAIL — tampering went unnoticed' END);
END $$;

-- --- 11. Overlapping tax-rate periods must be impossible -------------------
DO $$
DECLARE hsn TEXT;
BEGIN
  -- A code unique to this run, so re-running does not collide with the rows the
  -- last run left behind.
  hsn := '99' || lpad((floor(random() * 999999))::TEXT, 6, '0');
  INSERT INTO masters.hsn_codes (code, description) VALUES (hsn, 'Invariant test HSN');
  INSERT INTO masters.hsn_tax_rates (hsn_code, gst_rate, effective_from, effective_to)
    VALUES (hsn, 18, '2025-04-01', '2026-03-31');
  BEGIN
    -- Overlaps the period above by six months.
    INSERT INTO masters.hsn_tax_rates (hsn_code, gst_rate, effective_from, effective_to)
      VALUES (hsn, 12, '2025-10-01', NULL);
    INSERT INTO results VALUES ('tax rate periods cannot overlap', 'FAIL — overlap accepted');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results VALUES ('tax rate periods cannot overlap', 'pass — ' || SQLERRM);
  END;
END $$;

\set QUIET off
SELECT check_name, outcome FROM results ORDER BY check_name;
SELECT count(*) FILTER (WHERE outcome LIKE 'FAIL%') AS failures,
       count(*) AS total
  FROM results;
