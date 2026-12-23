-- ===========================================================================
-- Fixed assets and depreciation (PRD F13).
--
-- Three departures from the DDL sketched in database.md, each on purpose:
--
-- 1. No `asset_blocks` table. Rates and useful lives are law, not tenant data:
--    they live in the assets module's catalogue, next to the citation. A copy
--    per company would be a copy that goes stale.
--
-- 2. The income-tax computation is not stored. It is a pure function of the
--    register, so storing it would only create a second answer to disagree with.
--    `depreciation_runs` holds what was *posted*, which is the books figure.
--
-- 3. Accumulated depreciation is not a column on the asset. It is the opening
--    figure plus the lines of runs that still stand, so undoing a run needs no
--    second write that could be forgotten.
-- ===========================================================================

-- --- 1. Accounts -----------------------------------------------------------
ALTER TABLE masters.ledger_accounts DROP CONSTRAINT ledger_accounts_account_kind_check;
ALTER TABLE masters.ledger_accounts ADD CONSTRAINT ledger_accounts_account_kind_check
  CHECK (account_kind IN
    ('general','party','bank','cash','tax','stock','round_off','retained','fixed_asset'));

-- New companies get these from the chart-of-accounts seed. This is the same
-- list for the companies that already exist.
INSERT INTO masters.account_groups (company_id, name, nature, schedule3_head, sort_order, is_system)
SELECT c.id, g.name, g.nature, g.head, g.sort_order, true
  FROM platform.companies c
 CROSS JOIN (VALUES
   ('Fixed Assets',                'asset',   'Property, Plant and Equipment',         200),
   ('Intangible Assets',           'asset',   'Other Intangible Assets',               210),
   ('Depreciation & Amortisation', 'expense', 'Depreciation and Amortisation Expense', 705)
 ) AS g(name, nature, head, sort_order)
 WHERE NOT EXISTS (
   SELECT 1 FROM masters.account_groups x WHERE x.company_id = c.id AND x.name = g.name);

INSERT INTO masters.ledger_accounts (company_id, group_id, code, name, account_kind, is_system)
SELECT g.company_id, g.id, a.code, a.name, a.kind, true
  FROM masters.account_groups g
  JOIN (VALUES
   ('1500', 'Land',                       'Fixed Assets',                'fixed_asset'),
   ('1510', 'Buildings',                  'Fixed Assets',                'fixed_asset'),
   ('1520', 'Plant & Machinery',          'Fixed Assets',                'fixed_asset'),
   ('1530', 'Furniture & Fittings',       'Fixed Assets',                'fixed_asset'),
   ('1540', 'Computers',                  'Fixed Assets',                'fixed_asset'),
   ('1550', 'Vehicles',                   'Fixed Assets',                'fixed_asset'),
   ('1560', 'Office Equipment',           'Fixed Assets',                'fixed_asset'),
   ('1590', 'Accumulated Depreciation',   'Fixed Assets',                'general'),
   ('1600', 'Software & Intangibles',     'Intangible Assets',           'fixed_asset'),
   ('1690', 'Accumulated Amortisation',   'Intangible Assets',           'general'),
   ('4600', 'Profit on Sale of Assets',   'Other Income',                'general'),
   ('6500', 'Depreciation',               'Depreciation & Amortisation', 'general'),
   ('6550', 'Loss on Sale of Assets',     'Indirect Expenses',           'general')
  ) AS a(code, name, grp, kind) ON a.grp = g.name
 WHERE g.parent_id IS NULL
ON CONFLICT (company_id, code) DO NOTHING;

-- --- 2. Input credit that the law withholds --------------------------------
-- GST on a motor car, among others, is not creditable (CGST Act s.17(5)). The
-- tax is then part of what the thing cost, so the line has to say so.
ALTER TABLE ledger.voucher_lines
  ADD COLUMN itc_eligible BOOLEAN NOT NULL DEFAULT true;

-- --- 3. The register --------------------------------------------------------
CREATE TABLE ledger.assets (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id        UUID NOT NULL REFERENCES platform.companies(id),
  code              TEXT NOT NULL,
  name              TEXT NOT NULL,
  -- Serial number, registration number: whatever is on the thing itself.
  identifier        TEXT,
  -- Key into the module's catalogue: tax block, rate and statutory life.
  category          TEXT NOT NULL,

  acquired_on       DATE NOT NULL,
  -- Drives both computations. Null until it is actually in use.
  put_to_use_on     DATE,
  cost              NUMERIC(18,4) NOT NULL CHECK (cost > 0),
  residual_value    NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (residual_value >= 0),
  -- Null for land, which does not wear out.
  life_years        SMALLINT CHECK (life_years BETWEEN 1 AND 99),
  method            TEXT NOT NULL DEFAULT 'slm' CHECK (method IN ('slm','wdv')),

  -- How it came to be ours, and therefore what was posted for it.
  source            TEXT NOT NULL CHECK (source IN ('bill','direct','opening')),
  source_voucher_id   UUID,
  source_voucher_date DATE,
  source_line_id    UUID REFERENCES ledger.voucher_lines(id),

  -- Owned before these books began: where the previous books had got to.
  opening_on          DATE,
  opening_accumulated NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (opening_accumulated >= 0),
  opening_tax_wdv     NUMERIC(18,4) CHECK (opening_tax_wdv >= 0),

  -- F13 AC4: suggested, never applied without someone saying so.
  additional_accepted_at TIMESTAMPTZ,
  additional_accepted_by UUID,

  disposed_on           DATE,
  disposal_value        NUMERIC(18,4) CHECK (disposal_value >= 0),
  -- Charged from the last run to the day it went, inside the disposal entry.
  disposal_depreciation NUMERIC(18,4) CHECK (disposal_depreciation >= 0),
  disposal_reference    TEXT,
  disposal_voucher_id   UUID,
  disposal_voucher_date DATE,
  -- The sales invoice that charged GST on it, when there was one.
  disposal_invoice_id   UUID,

  removed_at        TIMESTAMPTZ,
  removed_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID NOT NULL,

  UNIQUE (company_id, code),
  FOREIGN KEY (source_voucher_id, source_voucher_date)
    REFERENCES ledger.vouchers (id, voucher_date),
  FOREIGN KEY (disposal_voucher_id, disposal_voucher_date)
    REFERENCES ledger.vouchers (id, voucher_date),

  CHECK (put_to_use_on IS NULL OR put_to_use_on >= acquired_on),
  CHECK (residual_value < cost),
  CHECK (opening_accumulated <= cost - residual_value),
  CHECK ((source = 'opening') = (opening_on IS NOT NULL)),
  CHECK ((source = 'bill') = (source_line_id IS NOT NULL)),
  CHECK (disposed_on IS NULL OR
         (disposal_value IS NOT NULL AND disposal_depreciation IS NOT NULL
          AND disposal_voucher_id IS NOT NULL AND disposed_on >= acquired_on))
);

CREATE INDEX ix_assets_company ON ledger.assets (company_id, category);
CREATE INDEX ix_assets_source_line ON ledger.assets (source_line_id) WHERE source_line_id IS NOT NULL;

-- --- 4. What was posted ------------------------------------------------------
CREATE TABLE ledger.depreciation_runs (
  id                  UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id          UUID NOT NULL REFERENCES platform.companies(id),
  financial_year_id   UUID NOT NULL REFERENCES platform.financial_years(id),
  period_start        DATE NOT NULL,
  period_end          DATE NOT NULL,
  total               NUMERIC(18,4) NOT NULL CHECK (total > 0),
  status              TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','reversed')),
  voucher_id          UUID NOT NULL,
  voucher_date        DATE NOT NULL,
  reversal_voucher_id   UUID,
  reversal_voucher_date DATE,
  run_by              UUID NOT NULL,
  run_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  reversed_by         UUID,
  reversed_at         TIMESTAMPTZ,

  FOREIGN KEY (voucher_id, voucher_date) REFERENCES ledger.vouchers (id, voucher_date),
  FOREIGN KEY (reversal_voucher_id, reversal_voucher_date)
    REFERENCES ledger.vouchers (id, voucher_date),
  CHECK (period_end >= period_start),
  CHECK ((status = 'reversed') = (reversal_voucher_id IS NOT NULL))
);

-- The same period cannot be charged twice, whatever the application thinks.
CREATE UNIQUE INDEX ux_depreciation_runs_standing
  ON ledger.depreciation_runs (company_id, period_end) WHERE status = 'posted';

CREATE TABLE ledger.depreciation_lines (
  id            UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id    UUID NOT NULL REFERENCES platform.companies(id),
  run_id        UUID NOT NULL REFERENCES ledger.depreciation_runs(id),
  asset_id      UUID NOT NULL REFERENCES ledger.assets(id),
  opening_value NUMERIC(18,4) NOT NULL,
  depreciation  NUMERIC(18,4) NOT NULL CHECK (depreciation > 0),
  closing_value NUMERIC(18,4) NOT NULL CHECK (closing_value >= 0),
  UNIQUE (run_id, asset_id),
  CHECK (closing_value = opening_value - depreciation)
);

CREATE INDEX ix_depreciation_lines_asset ON ledger.depreciation_lines (company_id, asset_id);

-- --- 5. Isolation and grants --------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ledger.assets', 'ledger.depreciation_runs', 'ledger.depreciation_lines'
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
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %s TO vahi_app', t);
    -- Default privileges hand out DELETE. Nothing here is ever deleted.
    EXECUTE format('REVOKE DELETE ON %s FROM vahi_app', t);
    EXECUTE format('GRANT SELECT ON %s TO vahi_readonly', t);
  END LOOP;
END
$$;

-- What a run charged is part of the journal's explanation: append-only, as the
-- journal is. Undoing a run changes the run, never its lines.
REVOKE UPDATE ON ledger.depreciation_lines FROM vahi_app;
