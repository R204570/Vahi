-- ===========================================================================
-- Vahi — Ledger OS · 0001 foundation
--
-- Extensions, roles, bounded-context schemas, enums, tables, partitions.
-- The invariants (RLS, triggers, grants) land in the next migration so that a
-- reviewer can read "what exists" and "what is guaranteed" separately.
-- ===========================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE SCHEMA IF NOT EXISTS platform;
CREATE SCHEMA IF NOT EXISTS masters;
CREATE SCHEMA IF NOT EXISTS ledger;
CREATE SCHEMA IF NOT EXISTS compliance;
CREATE SCHEMA IF NOT EXISTS ops;

-- ---------------------------------------------------------------------------
-- UUID v7. PostgreSQL 17 has no built-in uuidv7(); it arrives in 18. Until then
-- this is the same construction: 48-bit millisecond timestamp, version 7,
-- RFC 4122 variant, random tail. Time-sortable keys keep the B-trees on
-- vouchers and journal_lines from fragmenting, and — unlike a serial — they
-- give an attacker no way to enumerate another tenant's rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.uuidv7() RETURNS uuid AS $$
DECLARE
  ts_ms BIGINT := (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT;
  b BYTEA := overlay(
       uuid_send(gen_random_uuid())
       PLACING substring(int8send(ts_ms) FROM 3)
       FROM 1 FOR 6);
BEGIN
  b := set_byte(b, 6, ((get_byte(b, 6) & 15) | 112));   -- version 7 (0111) in the high nibble
  b := set_byte(b, 8, ((get_byte(b, 8) & 63) | 128));   -- variant 10xx
  RETURN encode(b, 'hex')::uuid;
END;
$$ LANGUAGE plpgsql VOLATILE;

-- ---------------------------------------------------------------------------
-- Runtime roles.
--
-- SEC-4.1: the application connects as a role that is neither superuser nor
-- table owner, so it cannot bypass row-level security. The owner (the role
-- running these migrations) stays separate.
--
-- ⚠ The passwords below are DEVELOPMENT ONLY and are published in this
-- repository, so they are public knowledge. Before a deployment serves real
-- traffic:
--
--     ALTER ROLE vahi_app      PASSWORD '<generated>';
--     ALTER ROLE vahi_readonly PASSWORD '<generated>';
--
-- and point APP_DATABASE_URL / READONLY_DATABASE_URL at the new values. The
-- application refuses to boot in production while these defaults are still in
-- the connection string (see loadConfig).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vahi_app') THEN
    CREATE ROLE vahi_app LOGIN PASSWORD 'vahi_app_dev_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vahi_readonly') THEN
    CREATE ROLE vahi_readonly LOGIN PASSWORD 'vahi_readonly_dev_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public, platform, masters, ledger, compliance, ops TO vahi_app, vahi_readonly;

-- ===========================================================================
-- Enums
-- ===========================================================================
CREATE TYPE platform.org_kind    AS ENUM ('business', 'practice');
CREATE TYPE platform.entity_type AS ENUM (
  'proprietorship','partnership','llp','private_limited',
  'public_limited','huf','trust','society');
CREATE TYPE masters.party_role   AS ENUM ('customer','supplier','both');
CREATE TYPE ledger.voucher_kind  AS ENUM (
  'sales_invoice','bill_of_supply','export_invoice',
  'credit_note','debit_note','delivery_challan','quotation','proforma',
  'purchase_bill','purchase_return',
  'receipt','payment','contra','journal',
  'stock_journal','stock_transfer',
  'depreciation','opening_balance','closing');
CREATE TYPE ledger.voucher_status AS ENUM ('draft','pending_approval','posted','amended','cancelled');
CREATE TYPE ledger.tax_component  AS ENUM ('cgst','sgst','igst','cess','tds','tcs');

-- ===========================================================================
-- platform
-- ===========================================================================
CREATE TABLE platform.organizations (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  kind              platform.org_kind NOT NULL DEFAULT 'business',
  legal_name        TEXT NOT NULL,
  country           CHAR(2) NOT NULL DEFAULT 'IN',
  data_region       TEXT NOT NULL DEFAULT 'ap-south-1',
  encryption_key_id TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by        UUID
);

CREATE TABLE platform.companies (
  id               UUID PRIMARY KEY DEFAULT public.uuidv7(),
  organization_id  UUID NOT NULL REFERENCES platform.organizations(id),
  legal_name       TEXT NOT NULL,
  trade_name       TEXT,
  entity_type      platform.entity_type NOT NULL,
  industry         TEXT,
  pan              TEXT,
  pan_bidx         BYTEA,
  tan              TEXT,
  books_begin_on   DATE NOT NULL,
  base_currency    CHAR(3) NOT NULL DEFAULT 'INR',
  timezone         TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  valuation_method TEXT NOT NULL DEFAULT 'weighted_average'
                   CHECK (valuation_method IN ('fifo','weighted_average')),
  rounding_policy  TEXT NOT NULL DEFAULT 'nearest_1'
                   CHECK (rounding_policy IN ('nearest_1','nearest_5p','none')),
  settings         JSONB NOT NULL DEFAULT '{}',
  branding         JSONB NOT NULL DEFAULT '{}',
  archived_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID
);
CREATE INDEX ix_companies_org ON platform.companies (organization_id);

CREATE TABLE platform.gst_registrations (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id        UUID NOT NULL REFERENCES platform.companies(id),
  gstin             CHAR(15) NOT NULL,
  state_code        CHAR(2) NOT NULL,
  legal_name        TEXT NOT NULL,
  trade_name        TEXT,
  registration_type TEXT NOT NULL DEFAULT 'regular'
                    CHECK (registration_type IN ('regular','composition','casual','sez','isd')),
  filing_frequency  TEXT NOT NULL DEFAULT 'monthly'
                    CHECK (filing_frequency IN ('monthly','qrmp')),
  einvoice_mode     TEXT NOT NULL DEFAULT 'auto'
                    CHECK (einvoice_mode IN ('auto','optional','off')),
  address           JSONB NOT NULL DEFAULT '{}',
  is_primary        BOOLEAN NOT NULL DEFAULT false,
  verified_at       TIMESTAMPTZ,
  active_from       DATE,
  active_to         DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, gstin)
);

CREATE TABLE platform.branches (
  id          UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id  UUID NOT NULL REFERENCES platform.companies(id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  address     JSONB NOT NULL DEFAULT '{}',
  gstin_id    UUID REFERENCES platform.gst_registrations(id),
  archived_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);

CREATE TABLE platform.financial_years (
  id         UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id UUID NOT NULL REFERENCES platform.companies(id),
  label      TEXT NOT NULL,
  starts_on  DATE NOT NULL,
  ends_on    DATE NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closing','closed')),
  UNIQUE (company_id, starts_on),
  CHECK (ends_on > starts_on)
);

CREATE TABLE platform.users (
  id                  UUID PRIMARY KEY DEFAULT public.uuidv7(),
  email               CITEXT NOT NULL UNIQUE,
  email_verified_at   TIMESTAMPTZ,
  full_name           TEXT NOT NULL,
  phone               TEXT,
  phone_bidx          BYTEA,
  phone_verified_at   TIMESTAMPTZ,
  password_hash       TEXT,
  password_changed_at TIMESTAMPTZ,
  mfa_enabled         BOOLEAN NOT NULL DEFAULT false,
  mfa_secret          TEXT,
  locale              TEXT NOT NULL DEFAULT 'en-IN',
  failed_attempts     INT NOT NULL DEFAULT 0,
  locked_until        TIMESTAMPTZ,
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE platform.mfa_backup_codes (
  id        UUID PRIMARY KEY DEFAULT public.uuidv7(),
  user_id   UUID NOT NULL REFERENCES platform.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at   TIMESTAMPTZ
);
CREATE INDEX ix_backup_codes_user ON platform.mfa_backup_codes (user_id);

CREATE TABLE platform.sessions (
  id                 UUID PRIMARY KEY DEFAULT public.uuidv7(),
  user_id            UUID NOT NULL REFERENCES platform.users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  token_family       UUID NOT NULL,
  device_fingerprint TEXT NOT NULL,
  device_label       TEXT,
  trusted_until      TIMESTAMPTZ,
  ip                 INET,
  user_agent         TEXT,
  active_company_id  UUID,
  issued_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked_at         TIMESTAMPTZ,
  revoked_reason     TEXT
);
CREATE INDEX ix_sessions_user   ON platform.sessions (user_id, revoked_at);
CREATE INDEX ix_sessions_family ON platform.sessions (token_family);

CREATE TABLE platform.otp_challenges (
  id           UUID PRIMARY KEY DEFAULT public.uuidv7(),
  purpose      TEXT NOT NULL CHECK (purpose IN ('login','verify_phone','verify_email','step_up')),
  subject_hash TEXT NOT NULL,
  code_hash    TEXT NOT NULL,
  attempts     INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_otp_subject ON platform.otp_challenges (subject_hash, purpose);

CREATE TABLE platform.memberships (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  user_id           UUID NOT NULL REFERENCES platform.users(id),
  organization_id   UUID NOT NULL REFERENCES platform.organizations(id),
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('invited','active','suspended','removed')),
  invited_by        UUID REFERENCES platform.users(id),
  invite_expires_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, organization_id)
);

CREATE TABLE platform.roles (
  id                        UUID PRIMARY KEY DEFAULT public.uuidv7(),
  organization_id           UUID REFERENCES platform.organizations(id),
  key                       TEXT NOT NULL,
  name                      TEXT NOT NULL,
  description               TEXT,
  is_read_only              BOOLEAN NOT NULL DEFAULT false,
  counts_towards_seat_limit BOOLEAN NOT NULL DEFAULT true,
  is_system                 BOOLEAN NOT NULL DEFAULT false
);
-- NULL organization_id means a system role; NULLS NOT DISTINCT makes the
-- uniqueness of (system, key) actually hold.
CREATE UNIQUE INDEX ux_roles_org_key ON platform.roles (organization_id, key) NULLS NOT DISTINCT;

CREATE TABLE platform.role_permissions (
  role_id    UUID NOT NULL REFERENCES platform.roles(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY (role_id, permission)
);

CREATE TABLE platform.role_assignments (
  id            UUID PRIMARY KEY DEFAULT public.uuidv7(),
  membership_id UUID NOT NULL REFERENCES platform.memberships(id) ON DELETE CASCADE,
  role_id       UUID NOT NULL REFERENCES platform.roles(id),
  company_id    UUID REFERENCES platform.companies(id),
  branch_id     UUID REFERENCES platform.branches(id),
  voucher_types TEXT[] NOT NULL DEFAULT '{}',
  granted_by    UUID NOT NULL REFERENCES platform.users(id),
  granted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ
);
CREATE INDEX ix_role_assignments_membership ON platform.role_assignments (membership_id, revoked_at);

CREATE TABLE platform.practice_authorizations (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  practice_org_id   UUID NOT NULL REFERENCES platform.organizations(id),
  client_company_id UUID NOT NULL REFERENCES platform.companies(id),
  scope             TEXT NOT NULL DEFAULT 'read_only'
                    CHECK (scope IN ('read_only','prepare','file')),
  granted_by        UUID NOT NULL REFERENCES platform.users(id),
  granted_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at        TIMESTAMPTZ,
  UNIQUE (practice_org_id, client_company_id)
);

CREATE TABLE platform.audit_log (
  id              BIGSERIAL PRIMARY KEY,
  company_id      UUID,
  organization_id UUID,
  actor_id        UUID,
  actor_roles     TEXT[] NOT NULL DEFAULT '{}',
  action          TEXT NOT NULL,
  entity_type     TEXT NOT NULL,
  entity_id       TEXT,
  before          JSONB,
  after           JSONB,
  ip              INET,
  user_agent      TEXT,
  request_id      TEXT,
  reason          TEXT,
  occurred_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  prev_hash       TEXT,
  hash            TEXT NOT NULL
);
CREATE INDEX ix_audit_company ON platform.audit_log (company_id, occurred_at DESC);
CREATE INDEX ix_audit_entity  ON platform.audit_log (entity_type, entity_id);

CREATE TABLE platform.outbox_events (
  id               UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id       UUID,
  event_type       TEXT NOT NULL,
  event_version    INT NOT NULL DEFAULT 1,
  aggregate_type   TEXT NOT NULL,
  aggregate_id     TEXT NOT NULL,
  payload          JSONB NOT NULL,
  metadata         JSONB NOT NULL DEFAULT '{}',
  occurred_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at     TIMESTAMPTZ,
  attempts         INT NOT NULL DEFAULT 0,
  last_error       TEXT,
  dead_lettered_at TIMESTAMPTZ
);
-- The relay's hot path: unpublished rows, oldest first.
CREATE INDEX ix_outbox_unpublished ON platform.outbox_events (occurred_at)
  WHERE published_at IS NULL AND dead_lettered_at IS NULL;

CREATE TABLE platform.idempotency_records (
  key           TEXT PRIMARY KEY,
  company_id    UUID,
  user_id       UUID,
  endpoint      TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  status_code   INT NOT NULL,
  response_body JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX ix_idempotency_expiry ON platform.idempotency_records (expires_at);

-- ===========================================================================
-- masters
-- ===========================================================================
CREATE TABLE masters.account_groups (
  id             UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id     UUID NOT NULL REFERENCES platform.companies(id),
  parent_id      UUID REFERENCES masters.account_groups(id),
  name           TEXT NOT NULL,
  nature         TEXT NOT NULL CHECK (nature IN ('asset','liability','income','expense','equity')),
  schedule3_head TEXT,
  sort_order     INT NOT NULL DEFAULT 0,
  is_system      BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX ux_account_groups_name
  ON masters.account_groups (company_id, name, parent_id) NULLS NOT DISTINCT;

CREATE TABLE masters.ledger_accounts (
  id              UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id      UUID NOT NULL REFERENCES platform.companies(id),
  group_id        UUID NOT NULL REFERENCES masters.account_groups(id),
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  account_kind    TEXT NOT NULL CHECK (account_kind IN
                  ('general','party','bank','cash','tax','stock','round_off','retained')),
  opening_balance NUMERIC(18,4) NOT NULL DEFAULT 0,
  opening_dr_cr   CHAR(2) CHECK (opening_dr_cr IN ('DR','CR')),
  is_system       BOOLEAN NOT NULL DEFAULT false,
  archived_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE INDEX ix_ledger_accounts_name ON masters.ledger_accounts (company_id, name);

CREATE TABLE masters.parties (
  id                 UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id         UUID NOT NULL REFERENCES platform.companies(id),
  code               TEXT NOT NULL,
  name               TEXT NOT NULL,
  legal_name         TEXT,
  role               masters.party_role NOT NULL,
  gstin              CHAR(15),
  gstin_verified_at  TIMESTAMPTZ,
  pan                TEXT,
  pan_bidx           BYTEA,
  state_code         CHAR(2),
  email              TEXT,
  phone              TEXT,
  billing_address    JSONB NOT NULL DEFAULT '{}',
  shipping_address   JSONB NOT NULL DEFAULT '{}',
  ledger_account_id  UUID NOT NULL REFERENCES masters.ledger_accounts(id),
  payment_terms_days INT NOT NULL DEFAULT 30,
  credit_limit       NUMERIC(18,4),
  tds_section        TEXT,
  is_composition     BOOLEAN NOT NULL DEFAULT false,
  notes              TEXT,
  archived_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by         UUID,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by         UUID,
  UNIQUE (company_id, code)
);
CREATE INDEX ix_parties_name     ON masters.parties (company_id, name);
CREATE INDEX ix_parties_gstin    ON masters.parties (company_id, gstin);
CREATE INDEX ix_parties_pan_bidx ON masters.parties (company_id, pan_bidx);

CREATE TABLE masters.hsn_codes (
  code        TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  chapter     TEXT,
  min_digits  INT NOT NULL DEFAULT 4,
  is_service  BOOLEAN NOT NULL DEFAULT false
);

-- TR-3.2.3 — rates are effective-dated data. The exclusion constraint makes an
-- overlapping period physically impossible, so "which rate applied on that
-- date" always has exactly one answer.
CREATE TABLE masters.hsn_tax_rates (
  id               UUID PRIMARY KEY DEFAULT public.uuidv7(),
  hsn_code         TEXT NOT NULL REFERENCES masters.hsn_codes(code),
  gst_rate         NUMERIC(7,4) NOT NULL,
  cess_rate        NUMERIC(7,4) NOT NULL DEFAULT 0,
  cess_per_unit    NUMERIC(18,4),
  effective_from   DATE NOT NULL,
  effective_to     DATE,
  notification_ref TEXT,
  EXCLUDE USING gist (
    hsn_code WITH =,
    daterange(effective_from, COALESCE(effective_to, 'infinity'::date)) WITH &&
  )
);
CREATE INDEX ix_hsn_rates ON masters.hsn_tax_rates (hsn_code, effective_from DESC);

CREATE TABLE masters.uqc_codes (
  code        CHAR(3) PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE masters.items (
  id            UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id    UUID NOT NULL REFERENCES platform.companies(id),
  sku           TEXT NOT NULL,
  name          TEXT NOT NULL,
  description   TEXT,
  item_type     TEXT NOT NULL DEFAULT 'goods' CHECK (item_type IN ('goods','service')),
  hsn_code      TEXT REFERENCES masters.hsn_codes(code),
  uqc           CHAR(3) REFERENCES masters.uqc_codes(code),
  uom_label     TEXT,
  gst_rate      NUMERIC(7,4),
  sale_rate     NUMERIC(18,4),
  purchase_rate NUMERIC(18,4),
  reorder_level NUMERIC(18,4),
  track_batches BOOLEAN NOT NULL DEFAULT false,
  track_serials BOOLEAN NOT NULL DEFAULT false,
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, sku)
);
CREATE INDEX ix_items_name ON masters.items (company_id, name);

-- ===========================================================================
-- ledger
-- ===========================================================================
CREATE TABLE ledger.numbering_series (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id        UUID NOT NULL REFERENCES platform.companies(id),
  branch_id         UUID REFERENCES platform.branches(id),
  kind              ledger.voucher_kind NOT NULL,
  financial_year_id UUID NOT NULL REFERENCES platform.financial_years(id),
  prefix            TEXT NOT NULL DEFAULT '',
  suffix            TEXT NOT NULL DEFAULT '',
  padding           INT NOT NULL DEFAULT 4,
  next_number       BIGINT NOT NULL DEFAULT 1,
  reset_policy      TEXT NOT NULL DEFAULT 'fy' CHECK (reset_policy IN ('fy','never','monthly')),
  is_active         BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ux_numbering_series
  ON ledger.numbering_series (company_id, branch_id, kind, financial_year_id) NULLS NOT DISTINCT;

CREATE TABLE ledger.number_allocations (
  id           UUID PRIMARY KEY DEFAULT public.uuidv7(),
  series_id    UUID NOT NULL REFERENCES ledger.numbering_series(id),
  number       TEXT NOT NULL,
  sequence     BIGINT NOT NULL,
  voucher_id   UUID,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (series_id, number)
);

CREATE TABLE ledger.period_locks (
  id            UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id    UUID NOT NULL REFERENCES platform.companies(id),
  locked_from   DATE NOT NULL,
  locked_to     DATE NOT NULL,
  reason        TEXT NOT NULL,
  locked_by     UUID NOT NULL,
  locked_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  unlocked_by   UUID,
  unlocked_at   TIMESTAMPTZ,
  unlock_reason TEXT,
  CHECK (locked_to >= locked_from)
);
CREATE INDEX ix_period_locks ON ledger.period_locks (company_id, locked_from, locked_to);

-- Partitioned by voucher_date. Range partitioning aligned to the financial year
-- keeps a year's postings physically together, which is how they are always
-- queried, and makes archival a DETACH rather than a DELETE of millions of rows.
CREATE TABLE ledger.vouchers (
  id                  UUID NOT NULL DEFAULT public.uuidv7(),
  company_id          UUID NOT NULL REFERENCES platform.companies(id),
  branch_id           UUID,
  financial_year_id   UUID NOT NULL REFERENCES platform.financial_years(id),
  kind                ledger.voucher_kind NOT NULL,
  status              ledger.voucher_status NOT NULL DEFAULT 'draft',
  series_id           UUID REFERENCES ledger.numbering_series(id),
  number              TEXT,
  voucher_date        DATE NOT NULL,
  due_date            DATE,
  party_id            UUID REFERENCES masters.parties(id),
  gst_registration_id UUID REFERENCES platform.gst_registrations(id),
  place_of_supply     CHAR(2),
  is_reverse_charge   BOOLEAN NOT NULL DEFAULT false,
  is_export           BOOLEAN NOT NULL DEFAULT false,
  export_type         TEXT CHECK (export_type IN ('with_lut','with_payment')),
  currency            CHAR(3) NOT NULL DEFAULT 'INR',
  exchange_rate       NUMERIC(18,6) NOT NULL DEFAULT 1,
  subtotal            NUMERIC(18,4) NOT NULL DEFAULT 0,
  discount_total      NUMERIC(18,4) NOT NULL DEFAULT 0,
  tax_total           NUMERIC(18,4) NOT NULL DEFAULT 0,
  cess_total          NUMERIC(18,4) NOT NULL DEFAULT 0,
  round_off           NUMERIC(18,4) NOT NULL DEFAULT 0,
  grand_total         NUMERIC(18,4) NOT NULL DEFAULT 0,
  reference           TEXT,
  narration           TEXT,
  internal_note       TEXT,
  supersedes_id       UUID,
  reversal_of_id      UUID,
  import_batch_id     UUID,
  idempotency_key     TEXT,
  approved_by         UUID,
  approved_at         TIMESTAMPTZ,
  posted_at           TIMESTAMPTZ,
  posted_by           UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by          UUID NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by          UUID,
  PRIMARY KEY (id, voucher_date),
  CONSTRAINT posted_has_number
    CHECK ((status <> 'posted') OR (number IS NOT NULL AND posted_at IS NOT NULL))
) PARTITION BY RANGE (voucher_date);

-- PostgreSQL will not accept a unique index on a partitioned table unless the
-- index contains the partition key, and adding voucher_date to the invoice
-- number key would destroy its meaning: two invoices numbered AT/26-27/0001 on
-- different days must still collide.
--
-- So uniqueness is enforced per partition instead. That is equivalent here, not
-- a weakening: partitions are aligned to the financial year, the key already
-- contains financial_year_id, and a trigger (see 0002) rejects any voucher
-- whose date falls outside its own financial year. Two rows sharing the key
-- therefore always land in the same partition, where the index catches them.
--
-- Idempotency is deliberately NOT enforced here — it lives in
-- platform.idempotency_records, which is unpartitioned and covers every
-- endpoint rather than just this table (TR-5.3).
CREATE INDEX ix_vouchers_idempotency
  ON ledger.vouchers (company_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX ix_vouchers_list  ON ledger.vouchers (company_id, kind, voucher_date DESC);
CREATE INDEX ix_vouchers_party ON ledger.vouchers (company_id, party_id, voucher_date DESC);
CREATE INDEX ix_vouchers_status ON ledger.vouchers (company_id, status);

CREATE TABLE ledger.journal_lines (
  id             UUID NOT NULL DEFAULT public.uuidv7(),
  company_id     UUID NOT NULL,
  voucher_id     UUID NOT NULL,
  voucher_date   DATE NOT NULL,
  line_no        INT NOT NULL,
  account_id     UUID NOT NULL REFERENCES masters.ledger_accounts(id),
  party_id       UUID,
  cost_centre_id UUID,
  debit          NUMERIC(18,4) NOT NULL DEFAULT 0,
  credit         NUMERIC(18,4) NOT NULL DEFAULT 0,
  currency       CHAR(3) NOT NULL DEFAULT 'INR',
  narration      TEXT,
  posted_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, voucher_date),
  CONSTRAINT journal_line_nonneg CHECK (debit >= 0 AND credit >= 0),
  CONSTRAINT journal_line_one_side CHECK ((debit = 0) <> (credit = 0)),
  FOREIGN KEY (voucher_id, voucher_date) REFERENCES ledger.vouchers (id, voucher_date)
) PARTITION BY RANGE (voucher_date);

CREATE INDEX ix_journal_account ON ledger.journal_lines (company_id, account_id, voucher_date);
CREATE INDEX ix_journal_voucher ON ledger.journal_lines (voucher_id);

CREATE TABLE ledger.voucher_lines (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id        UUID NOT NULL,
  voucher_id        UUID NOT NULL,
  voucher_date      DATE NOT NULL,
  line_no           INT NOT NULL,
  item_id           UUID REFERENCES masters.items(id),
  description       TEXT NOT NULL,
  hsn_code          TEXT,
  uqc               CHAR(3),
  quantity          NUMERIC(18,4) NOT NULL DEFAULT 1,
  rate              NUMERIC(18,4) NOT NULL DEFAULT 0,
  discount_pct      NUMERIC(7,4) NOT NULL DEFAULT 0,
  discount_amount   NUMERIC(18,4) NOT NULL DEFAULT 0,
  taxable_value     NUMERIC(18,4) NOT NULL DEFAULT 0,
  gst_rate          NUMERIC(7,4) NOT NULL DEFAULT 0,
  godown_id         UUID,
  batch_id          UUID,
  cost_centre_id    UUID,
  ledger_account_id UUID REFERENCES masters.ledger_accounts(id),
  UNIQUE (voucher_id, line_no),
  FOREIGN KEY (voucher_id, voucher_date)
    REFERENCES ledger.vouchers (id, voucher_date) ON DELETE CASCADE
);
CREATE INDEX ix_voucher_lines_item ON ledger.voucher_lines (company_id, item_id);

CREATE TABLE ledger.line_taxes (
  id              UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id      UUID NOT NULL,
  voucher_line_id UUID NOT NULL REFERENCES ledger.voucher_lines(id) ON DELETE CASCADE,
  component       ledger.tax_component NOT NULL,
  rate            NUMERIC(7,4) NOT NULL,
  amount          NUMERIC(18,4) NOT NULL,
  account_id      UUID NOT NULL REFERENCES masters.ledger_accounts(id),
  UNIQUE (voucher_line_id, component)
);

-- ---------------------------------------------------------------------------
-- Partitions. One per financial year, plus a DEFAULT so a stray date is caught
-- by a constraint rather than by an insert failure at 6pm on the 20th.
-- ---------------------------------------------------------------------------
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
END;
$$ LANGUAGE plpgsql;

-- Gapless, per-financial-year invoice numbering, enforced on each partition.
CREATE OR REPLACE FUNCTION ledger.attach_voucher_number_index(p_partition TEXT) RETURNS void AS $$
BEGIN
  EXECUTE format(
    'CREATE UNIQUE INDEX IF NOT EXISTS ux_voucher_number_%s
       ON ledger.%I (company_id, branch_id, kind, financial_year_id, number)
       NULLS NOT DISTINCT
       WHERE number IS NOT NULL',
    p_partition, p_partition);
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS ledger.vouchers_default      PARTITION OF ledger.vouchers      DEFAULT;
CREATE TABLE IF NOT EXISTS ledger.journal_lines_default PARTITION OF ledger.journal_lines DEFAULT;

DO $$
DECLARE y INT;
BEGIN
  FOR y IN 2019..2032 LOOP
    PERFORM ledger.ensure_fy_partitions(y);
  END LOOP;
  PERFORM ledger.attach_voucher_number_index('vouchers_default');
END
$$;

-- ===========================================================================
-- ops
-- ===========================================================================
CREATE TABLE ops.job_queue (
  id           UUID PRIMARY KEY DEFAULT public.uuidv7(),
  queue        TEXT NOT NULL,
  name         TEXT NOT NULL,
  payload      JSONB NOT NULL,
  company_id   UUID,
  run_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at   TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  failed_at    TIMESTAMPTZ,
  attempts     INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  last_error   TEXT,
  locked_by    TEXT,
  locked_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_job_queue_ready ON ops.job_queue (queue, run_at)
  WHERE completed_at IS NULL AND failed_at IS NULL;

CREATE TABLE ops.stored_documents (
  id           UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id   UUID NOT NULL REFERENCES platform.companies(id),
  storage_key  TEXT NOT NULL UNIQUE,
  file_name    TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size    INT NOT NULL,
  sha256       TEXT NOT NULL,
  entity_type  TEXT,
  entity_id    TEXT,
  scan_status  TEXT NOT NULL DEFAULT 'pending'
               CHECK (scan_status IN ('pending','clean','infected','failed')),
  uploaded_by  UUID NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_documents_entity ON ops.stored_documents (company_id, entity_type, entity_id);
