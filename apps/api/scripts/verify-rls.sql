-- ===========================================================================
-- SEC-4.4 — the cross-tenant negative suite. A release gate.
--
-- Everything here runs as `vahi_app`, the role that actually serves traffic.
-- It attempts to read and write another tenant's rows, and to read anything at
-- all with no scope set. Every attempt must come back empty or refused.
--
-- Run: psql -U postgres -d vahi -f verify-rls.sql
-- ===========================================================================
\set QUIET on
\pset pager off

-- --- Two tenants, created as the owner --------------------------------------
DO $$
DECLARE o1 UUID; o2 UUID; c1 UUID; c2 UUID; g1 UUID; g2 UUID; a1 UUID; a2 UUID;
BEGIN
  INSERT INTO platform.organizations (legal_name, encryption_key_id)
    VALUES ('Tenant A', 'local/a') RETURNING id INTO o1;
  INSERT INTO platform.organizations (legal_name, encryption_key_id)
    VALUES ('Tenant B', 'local/b') RETURNING id INTO o2;

  INSERT INTO platform.companies (organization_id, legal_name, entity_type, books_begin_on)
    VALUES (o1, 'Alpha Traders', 'proprietorship', '2025-04-01') RETURNING id INTO c1;
  INSERT INTO platform.companies (organization_id, legal_name, entity_type, books_begin_on)
    VALUES (o2, 'Beta Exports', 'private_limited', '2025-04-01') RETURNING id INTO c2;

  INSERT INTO masters.account_groups (company_id, name, nature)
    VALUES (c1, 'Debtors', 'asset') RETURNING id INTO g1;
  INSERT INTO masters.account_groups (company_id, name, nature)
    VALUES (c2, 'Debtors', 'asset') RETURNING id INTO g2;

  INSERT INTO masters.ledger_accounts (company_id, group_id, code, name, account_kind)
    VALUES (c1, g1, 'A-CUST', 'Alpha Customer', 'party') RETURNING id INTO a1;
  INSERT INTO masters.ledger_accounts (company_id, group_id, code, name, account_kind)
    VALUES (c2, g2, 'B-CUST', 'Beta Customer', 'party') RETURNING id INTO a2;

  INSERT INTO masters.parties (company_id, code, name, role, ledger_account_id)
    VALUES (c1, 'P-A', 'Alpha secret customer', 'customer', a1);
  INSERT INTO masters.parties (company_id, code, name, role, ledger_account_id)
    VALUES (c2, 'P-B', 'Beta secret customer', 'customer', a2);

  DROP TABLE IF EXISTS rls_fixture;
  CREATE TABLE rls_fixture AS SELECT o1 AS org_a, o2 AS org_b, c1 AS co_a, c2 AS co_b;
  GRANT SELECT ON rls_fixture TO vahi_app;
END $$;

CREATE TABLE IF NOT EXISTS rls_results (check_name TEXT, outcome TEXT);
TRUNCATE rls_results;
GRANT INSERT, SELECT ON rls_results TO vahi_app;

-- ===========================================================================
-- From here on we are the application role, with no way to bypass RLS.
-- ===========================================================================
SET ROLE vahi_app;

-- --- 1. No scope set at all: must see nothing (fail-closed) -----------------
BEGIN;
  INSERT INTO rls_results
  SELECT 'unscoped read returns zero rows',
         CASE WHEN count(*) = 0 THEN 'pass — ' || count(*) || ' rows'
              ELSE 'FAIL — leaked ' || count(*) || ' rows' END
    FROM masters.parties;
COMMIT;

-- --- 2. Scoped to A: must see only A ----------------------------------------
BEGIN;
  SELECT set_config('app.organization_id', (SELECT org_a::TEXT FROM rls_fixture), true);
  SELECT set_config('app.company_id',      (SELECT co_a::TEXT  FROM rls_fixture), true);

  INSERT INTO rls_results
  SELECT 'scoped read sees only its own tenant',
         CASE WHEN count(*) = 1 AND min(name) = 'Alpha secret customer'
              THEN 'pass — 1 own row'
              ELSE 'FAIL — saw ' || count(*) || ' rows: ' || coalesce(string_agg(name, ', '), 'none') END
    FROM masters.parties;

  -- 3. Reading B's row by primary key while scoped to A
  INSERT INTO rls_results
  SELECT 'targeted cross-tenant read returns nothing',
         CASE WHEN count(*) = 0 THEN 'pass' ELSE 'FAIL — read another tenant by id' END
    FROM masters.parties WHERE company_id = (SELECT co_b FROM rls_fixture);

  -- 4. Company list is org-scoped
  INSERT INTO rls_results
  SELECT 'company list is limited to the org',
         CASE WHEN count(*) = 1 AND min(legal_name) = 'Alpha Traders'
              THEN 'pass' ELSE 'FAIL — saw ' || coalesce(string_agg(legal_name, ', '), 'none') END
    FROM platform.companies;
COMMIT;

-- --- 5. Writing a row stamped with another tenant's id ----------------------
BEGIN;
  SELECT set_config('app.organization_id', (SELECT org_a::TEXT FROM rls_fixture), true);
  SELECT set_config('app.company_id',      (SELECT co_a::TEXT  FROM rls_fixture), true);
  SAVEPOINT attempt;
  DO $$
  DECLARE v_other_company UUID; v_account UUID;
  BEGIN
    SELECT co_b INTO v_other_company FROM rls_fixture;
    SELECT id INTO v_account FROM masters.ledger_accounts LIMIT 1;
    INSERT INTO masters.parties (company_id, code, name, role, ledger_account_id)
      VALUES (v_other_company, 'HACK', 'Injected into tenant B', 'customer', v_account);
    INSERT INTO rls_results VALUES ('cross-tenant write is refused', 'FAIL — the insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO rls_results VALUES ('cross-tenant write is refused', 'pass — ' || SQLERRM);
  END $$;
COMMIT;

-- --- 6. Journal lines are append-only for this role -------------------------
BEGIN;
  SELECT set_config('app.organization_id', (SELECT org_a::TEXT FROM rls_fixture), true);
  SELECT set_config('app.company_id',      (SELECT co_a::TEXT  FROM rls_fixture), true);
  DO $$
  BEGIN
    UPDATE ledger.journal_lines SET debit = 0 WHERE true;
    INSERT INTO rls_results VALUES ('journal lines cannot be updated', 'FAIL — UPDATE was permitted');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_results VALUES ('journal lines cannot be updated', 'pass — permission denied');
  WHEN OTHERS THEN
    INSERT INTO rls_results VALUES ('journal lines cannot be updated', 'pass — ' || SQLERRM);
  END $$;

  DO $$
  BEGIN
    DELETE FROM ledger.journal_lines WHERE true;
    INSERT INTO rls_results VALUES ('journal lines cannot be deleted', 'FAIL — DELETE was permitted');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_results VALUES ('journal lines cannot be deleted', 'pass — permission denied');
  WHEN OTHERS THEN
    INSERT INTO rls_results VALUES ('journal lines cannot be deleted', 'pass — ' || SQLERRM);
  END $$;
COMMIT;

-- --- 7. The audit log cannot be rewritten, by anyone ------------------------
BEGIN;
  DO $$
  BEGIN
    UPDATE platform.audit_log SET action = 'nothing to see here' WHERE true;
    INSERT INTO rls_results VALUES ('audit log cannot be altered', 'FAIL — UPDATE was permitted');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_results VALUES ('audit log cannot be altered', 'pass — permission denied');
  WHEN OTHERS THEN
    INSERT INTO rls_results VALUES ('audit log cannot be altered', 'pass — ' || SQLERRM);
  END $$;
COMMIT;

-- --- 8. Scope does not survive the transaction that set it ------------------
-- This is the pooled-connection leak (SEC-4.3): the same session, a new
-- transaction, must be back to seeing nothing.
BEGIN;
  INSERT INTO rls_results
  SELECT 'scope does not leak into the next transaction',
         CASE WHEN count(*) = 0 THEN 'pass — scope was discarded at COMMIT'
              ELSE 'FAIL — still seeing ' || count(*) || ' rows' END
    FROM masters.parties;
COMMIT;

RESET ROLE;

-- --- 9. No books table was added without its lock ---------------------------
-- The checks above try the door on a few tables. This asks about every one, so
-- a new migration that forgets RLS fails here rather than in a customer's books.
INSERT INTO rls_results
SELECT 'every books table has RLS forced',
       CASE WHEN count(*) = 0 THEN 'pass'
            ELSE 'FAIL — ' || string_agg(n.nspname || '.' || c.relname, ', ') END
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'company_id'
 WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
   AND n.nspname IN ('masters', 'ledger')
   AND NOT (c.relrowsecurity AND c.relforcerowsecurity);

\set QUIET off
SELECT check_name, outcome FROM rls_results ORDER BY check_name;
SELECT count(*) FILTER (WHERE outcome LIKE 'FAIL%') AS failures, count(*) AS total FROM rls_results;
