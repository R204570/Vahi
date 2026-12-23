# Vahi — Ledger OS
## Database Design

| Field | Value |
|---|---|
| Document | Database Design v1.0 |
| Engine | PostgreSQL 16 |
| Companion docs | [PRD.md](PRD.md) · [technical_req.md](technical_req.md) · [Architecture.md](Architecture.md) |

---

## 1. Design principles

| # | Principle | Implementation |
|---|---|---|
| D1 | **The ledger is the system of record.** Every document produces balanced journal lines. | `vouchers` → `journal_lines`, balance enforced by a deferred constraint trigger |
| D2 | **Posted rows are immutable.** | `UPDATE`/`DELETE` revoked from the app role on posting tables; corrections are reversals or amendments |
| D3 | **Tenant isolation is a database property**, not an application convention. | RLS `FORCE`d on every tenant table |
| D4 | **A module owns its tables.** No cross-module foreign keys except to platform tables. | Ownership declared per schema; asserted in CI |
| D5 | **Reference data is data, not enum code.** Tax rates, HSN, depreciation blocks are effective-dated rows. | `*_versions` tables with `effective_from` / `effective_to` |
| D6 | **Derived data is disposable.** Any read model can be rebuilt from the write model. | Materialised views + projection tables, rebuildable |
| D7 | **Nothing financial is soft-deleted.** | Masters use `archived_at`; financial rows are never deleted |
| D8 | **Money never touches a float.** | `NUMERIC(18,4)` throughout, with an explicit currency |

---

## 2. Conventions

| Aspect | Convention |
|---|---|
| Naming | `snake_case`; tables plural; join tables `a_b`; booleans `is_*` / `has_*`; timestamps `*_at` |
| Primary keys | `UUID v7` (`id`) — time-sortable, no cross-tenant enumeration, index-friendly |
| Natural keys | Kept as unique constraints alongside the surrogate, never as the PK |
| Tenant key | Every tenant table carries `company_id UUID NOT NULL` |
| Timestamps | `TIMESTAMPTZ`, stored UTC |
| Dates | `DATE` for accounting dates (a voucher date has no time zone) |
| Money | `NUMERIC(18,4)` + `currency CHAR(3)` |
| Quantity | `NUMERIC(18,4)` |
| Rate / percent | `NUMERIC(9,4)` / `NUMERIC(7,4)` |
| Audit columns | `created_at`, `created_by`, `updated_at`, `updated_by` on every table |
| Financial extras | `posted_at`, `posted_by` on posting tables |
| Enums | PostgreSQL `ENUM` for fixed technical sets; reference tables where customers extend |
| Free-form | `JSONB` with a validating `CHECK` — never a schemaless dumping ground |
| Schemas | One PostgreSQL schema per bounded context (`ledger`, `billing`, `tax`, …) |

---

## 3. Schema map

```mermaid
graph TB
    subgraph platform
        P1[organizations] --> P2[companies]
        P2 --> P3[gst_registrations]
        P2 --> P4[branches]
        P2 --> P5[financial_years]
        U1[users] --> U2[memberships]
        U2 --> U3[role_assignments]
        A1[audit_log]
        S1[subscriptions] --> S2[plans]
    end
    subgraph masters
        M1[parties] --> M2[party_addresses]
        M1 --> M3[party_bank_accounts]
        M4[items] --> M5[hsn_codes]
        M6[ledger_accounts] --> M7[account_groups]
        M8[godowns]
        M9[cost_centres]
    end
    subgraph ledger
        L1[vouchers] --> L2[journal_lines]
        L1 --> L3[voucher_lines]
        L3 --> L4[line_taxes]
        L5[numbering_series] --> L6[number_allocations]
        L7[period_locks]
    end
    subgraph compliance
        C1[einvoice_irns]
        C2[eway_bills]
        C3[gst_returns] --> C4[gst_return_sections]
        C5[gstr2b_documents] --> C6[itc_matches]
    end
    subgraph operations
        O1[bank_accounts] --> O2[bank_transactions]
        O2 --> O3[reconciliation_matches]
        O4[stock_movements]
        O5[asset_blocks] --> O6[assets] --> O7[depreciation_lines]
        O8[documents]
        O9[outbox_events]
    end

    P2 -.company_id.-> masters
    P2 -.company_id.-> ledger
    P2 -.company_id.-> compliance
    P2 -.company_id.-> operations
    L1 --> C1 & C2
    L1 --> O4
```

---

## 4. Platform and tenancy

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ COMPANIES : owns
    COMPANIES ||--o{ GST_REGISTRATIONS : has
    COMPANIES ||--o{ BRANCHES : has
    COMPANIES ||--o{ FINANCIAL_YEARS : has
    USERS ||--o{ MEMBERSHIPS : has
    ORGANIZATIONS ||--o{ MEMBERSHIPS : contains
    MEMBERSHIPS ||--o{ ROLE_ASSIGNMENTS : granted
    ROLES ||--o{ ROLE_ASSIGNMENTS : defines
    ROLES ||--o{ ROLE_PERMISSIONS : contains
    ORGANIZATIONS ||--o{ PRACTICE_AUTHORIZATIONS : grants
    ORGANIZATIONS ||--|| SUBSCRIPTIONS : holds
    PLANS ||--o{ SUBSCRIPTIONS : priced_by
```

```sql
CREATE TYPE org_kind AS ENUM ('business', 'practice');

CREATE TABLE organizations (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  kind            org_kind NOT NULL DEFAULT 'business',
  legal_name      TEXT NOT NULL,
  country         CHAR(2) NOT NULL DEFAULT 'IN',
  data_region     TEXT NOT NULL DEFAULT 'ap-south-1',
  encryption_key_id TEXT NOT NULL,             -- KMS-wrapped tenant DEK reference
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      UUID,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by      UUID
);

CREATE TYPE entity_type AS ENUM (
  'proprietorship','partnership','llp','private_limited',
  'public_limited','huf','trust','society'
);

CREATE TABLE companies (
  id                UUID PRIMARY KEY DEFAULT uuidv7(),
  organization_id   UUID NOT NULL REFERENCES organizations(id),
  legal_name        TEXT NOT NULL,
  trade_name        TEXT,
  entity_type       entity_type NOT NULL,
  industry          TEXT,
  pan               TEXT,                      -- encrypted; blind index below
  pan_bidx          BYTEA,                     -- HMAC blind index for lookup
  tan               TEXT,
  books_begin_on    DATE NOT NULL,
  base_currency     CHAR(3) NOT NULL DEFAULT 'INR',
  timezone          TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  valuation_method  TEXT NOT NULL DEFAULT 'weighted_average'
                    CHECK (valuation_method IN ('fifo','weighted_average')),
  rounding_policy   TEXT NOT NULL DEFAULT 'nearest_1'
                    CHECK (rounding_policy IN ('nearest_1','nearest_5p','none')),
  settings          JSONB NOT NULL DEFAULT '{}',
  branding          JSONB NOT NULL DEFAULT '{}',   -- logo, accent, template — see §16
  archived_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by        UUID
);

CREATE TABLE gst_registrations (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL REFERENCES companies(id),
  gstin           CHAR(15) NOT NULL,
  state_code      CHAR(2)  NOT NULL,
  legal_name      TEXT NOT NULL,
  trade_name      TEXT,
  registration_type TEXT NOT NULL
                    CHECK (registration_type IN ('regular','composition','casual','sez','isd')),
  filing_frequency  TEXT NOT NULL DEFAULT 'monthly'
                    CHECK (filing_frequency IN ('monthly','qrmp')),
  einvoice_mode     TEXT NOT NULL DEFAULT 'auto'
                    CHECK (einvoice_mode IN ('auto','optional','off')),
  address         JSONB NOT NULL,
  is_primary      BOOLEAN NOT NULL DEFAULT false,
  verified_at     TIMESTAMPTZ,
  active_from     DATE,
  active_to       DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, gstin)
);

CREATE TABLE financial_years (
  id           UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id   UUID NOT NULL REFERENCES companies(id),
  label        TEXT NOT NULL,                  -- 'FY 2025-26'
  starts_on    DATE NOT NULL,
  ends_on      DATE NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open'
               CHECK (status IN ('open','closing','closed')),
  UNIQUE (company_id, starts_on),
  CHECK (ends_on > starts_on)
);
```

### 4.1 Identity and access

```sql
CREATE TABLE users (
  id               UUID PRIMARY KEY DEFAULT uuidv7(),
  email            CITEXT NOT NULL UNIQUE,
  email_verified_at TIMESTAMPTZ,
  phone            TEXT,                       -- encrypted
  phone_bidx       BYTEA,
  phone_verified_at TIMESTAMPTZ,
  password_hash    TEXT,                       -- Argon2id; NULL for OIDC-only
  password_changed_at TIMESTAMPTZ,
  mfa_enabled      BOOLEAN NOT NULL DEFAULT false,
  mfa_secret       TEXT,                       -- encrypted TOTP secret
  locale           TEXT NOT NULL DEFAULT 'en-IN',
  failed_attempts  INT NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ,
  last_login_at    TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE mfa_backup_codes (
  id         UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id    UUID NOT NULL REFERENCES users(id),
  code_hash  TEXT NOT NULL,
  used_at    TIMESTAMPTZ
);

CREATE TABLE sessions (
  id                 UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id            UUID NOT NULL REFERENCES users(id),
  refresh_token_hash TEXT NOT NULL,
  token_family       UUID NOT NULL,            -- reuse of a rotated token kills the family
  device_fingerprint TEXT NOT NULL,
  device_label       TEXT,
  trusted_until      TIMESTAMPTZ,              -- "trust this device 30 days"
  ip                 INET,
  user_agent         TEXT,
  issued_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked_at         TIMESTAMPTZ,
  revoked_reason     TEXT
);

CREATE TABLE otp_challenges (
  id           UUID PRIMARY KEY DEFAULT uuidv7(),
  purpose      TEXT NOT NULL CHECK (purpose IN ('login','verify_phone','verify_email','step_up')),
  subject_hash TEXT NOT NULL,                  -- hashed phone/email, never plaintext
  code_hash    TEXT NOT NULL,
  attempts     INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id         UUID NOT NULL REFERENCES users(id),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('invited','active','suspended','removed')),
  invited_by      UUID REFERENCES users(id),
  invite_expires_at TIMESTAMPTZ,
  UNIQUE (user_id, organization_id)
);

CREATE TABLE roles (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  organization_id UUID REFERENCES organizations(id),   -- NULL = system role
  key            TEXT NOT NULL,      -- owner | accountant | billing_operator | auditor | practice_partner
  name           TEXT NOT NULL,
  is_read_only   BOOLEAN NOT NULL DEFAULT false,
  counts_towards_seat_limit BOOLEAN NOT NULL DEFAULT true,  -- auditor = false
  UNIQUE (organization_id, key)
);

CREATE TABLE role_permissions (
  role_id    UUID NOT NULL REFERENCES roles(id),
  permission TEXT NOT NULL,          -- 'invoice:post', 'purchase:read', 'return:file'
  PRIMARY KEY (role_id, permission)
);

CREATE TABLE role_assignments (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  membership_id UUID NOT NULL REFERENCES memberships(id),
  role_id       UUID NOT NULL REFERENCES roles(id),
  company_id    UUID REFERENCES companies(id),   -- NULL = all companies in org
  branch_id     UUID,                            -- NULL = all branches
  voucher_types TEXT[],                          -- NULL = all types
  granted_by    UUID NOT NULL REFERENCES users(id),
  granted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ
);

-- A CA practice's access to a client company. Client-granted, revocable.
CREATE TABLE practice_authorizations (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  practice_org_id UUID NOT NULL REFERENCES organizations(id),
  client_company_id UUID NOT NULL REFERENCES companies(id),
  scope           TEXT NOT NULL DEFAULT 'read_only'
                  CHECK (scope IN ('read_only','prepare','file')),
  granted_by      UUID NOT NULL REFERENCES users(id),
  granted_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at      TIMESTAMPTZ,
  UNIQUE (practice_org_id, client_company_id)
);
```

---

## 5. Masters

```mermaid
erDiagram
    PARTIES ||--o{ PARTY_ADDRESSES : has
    PARTIES ||--o{ PARTY_CONTACTS : has
    PARTIES ||--o{ PARTY_BANK_ACCOUNTS : has
    PARTIES ||--|| LEDGER_ACCOUNTS : posts_to
    ACCOUNT_GROUPS ||--o{ LEDGER_ACCOUNTS : groups
    ITEMS }o--|| HSN_CODES : classified_by
    ITEMS }o--|| UQC_CODES : measured_in
    ITEMS ||--o{ ITEM_BATCHES : tracked_as
    GODOWNS ||--o{ STOCK_BALANCES : holds
```

```sql
CREATE TYPE party_role AS ENUM ('customer','supplier','both');

CREATE TABLE parties (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL REFERENCES companies(id),
  code            TEXT NOT NULL,                    -- 'P-001'
  name            TEXT NOT NULL,
  legal_name      TEXT,
  role            party_role NOT NULL,
  gstin           CHAR(15),
  gstin_verified_at TIMESTAMPTZ,
  pan             TEXT,                             -- encrypted
  pan_bidx        BYTEA,
  state_code      CHAR(2),
  ledger_account_id UUID NOT NULL,                  -- every party IS a ledger account
  payment_terms_days INT NOT NULL DEFAULT 30,
  credit_limit    NUMERIC(18,4),
  price_list_id   UUID,
  tds_section     TEXT,
  is_composition  BOOLEAN NOT NULL DEFAULT false,
  archived_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      UUID,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by      UUID,
  UNIQUE (company_id, code),
  UNIQUE (company_id, gstin, name)
);

CREATE TABLE party_bank_accounts (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID NOT NULL REFERENCES companies(id),
  party_id       UUID NOT NULL REFERENCES parties(id),
  account_name   TEXT NOT NULL,
  bank_name      TEXT,
  account_number_enc BYTEA NOT NULL,       -- field-level encrypted (SEC-6.3)
  account_number_last4 CHAR(4) NOT NULL,   -- for masked display '•••• 4221'
  ifsc           TEXT,
  upi_id         TEXT,
  is_default     BOOLEAN NOT NULL DEFAULT false
);

-- Chart of accounts
CREATE TABLE account_groups (
  id          UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id  UUID NOT NULL REFERENCES companies(id),
  parent_id   UUID REFERENCES account_groups(id),
  name        TEXT NOT NULL,
  nature      TEXT NOT NULL CHECK (nature IN ('asset','liability','income','expense','equity')),
  schedule3_head TEXT,                     -- Schedule III mapping for financials
  is_system   BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (company_id, name, parent_id)
);

CREATE TABLE ledger_accounts (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id    UUID NOT NULL REFERENCES companies(id),
  group_id      UUID NOT NULL REFERENCES account_groups(id),
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  account_kind  TEXT NOT NULL
                CHECK (account_kind IN ('general','party','bank','cash','tax','stock','round_off','retained')),
  party_id      UUID REFERENCES parties(id),
  opening_balance NUMERIC(18,4) NOT NULL DEFAULT 0,
  opening_dr_cr CHAR(2) CHECK (opening_dr_cr IN ('DR','CR')),
  is_system     BOOLEAN NOT NULL DEFAULT false,
  archived_at   TIMESTAMPTZ,
  UNIQUE (company_id, code)
);

CREATE TABLE hsn_codes (             -- reference data, global
  code        TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  chapter     TEXT,
  min_digits  INT NOT NULL DEFAULT 4,
  is_service  BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE hsn_tax_rates (         -- effective-dated (D5)
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  hsn_code       TEXT NOT NULL REFERENCES hsn_codes(code),
  gst_rate       NUMERIC(7,4) NOT NULL,
  cess_rate      NUMERIC(7,4) NOT NULL DEFAULT 0,
  cess_per_unit  NUMERIC(18,4),
  effective_from DATE NOT NULL,
  effective_to   DATE,
  notification_ref TEXT,
  EXCLUDE USING gist (
    hsn_code WITH =,
    daterange(effective_from, COALESCE(effective_to,'infinity'::date)) WITH &&
  )
);

CREATE TABLE uqc_codes (             -- portal-accepted unit codes
  code        CHAR(3) PRIMARY KEY,   -- 'MTR','KGS','BAG','NOS'
  description TEXT NOT NULL
);

CREATE TABLE items (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id    UUID NOT NULL REFERENCES companies(id),
  sku           TEXT NOT NULL,
  name          TEXT NOT NULL,
  item_type     TEXT NOT NULL DEFAULT 'goods' CHECK (item_type IN ('goods','service')),
  hsn_code      TEXT REFERENCES hsn_codes(code),
  uqc           CHAR(3) REFERENCES uqc_codes(code),
  uom_label     TEXT,                          -- display: 'Mtr','Kg','Bag'
  gst_rate      NUMERIC(7,4),                  -- override; else resolved from HSN
  sale_rate     NUMERIC(18,4),
  purchase_rate NUMERIC(18,4),
  reorder_level NUMERIC(18,4),
  track_batches BOOLEAN NOT NULL DEFAULT false,
  track_serials BOOLEAN NOT NULL DEFAULT false,
  income_account_id  UUID REFERENCES ledger_accounts(id),
  expense_account_id UUID REFERENCES ledger_accounts(id),
  stock_account_id   UUID REFERENCES ledger_accounts(id),
  archived_at   TIMESTAMPTZ,
  UNIQUE (company_id, sku)
);
```

---

## 6. The ledger — core write model

This is the heart. Everything else is context.

```mermaid
erDiagram
    VOUCHERS ||--|{ JOURNAL_LINES : posts
    VOUCHERS ||--o{ VOUCHER_LINES : itemises
    VOUCHER_LINES ||--o{ LINE_TAXES : taxed_by
    VOUCHERS ||--o{ STOCK_MOVEMENTS : moves
    VOUCHERS ||--o{ ALLOCATIONS : settles
    VOUCHERS ||--o| EINVOICE_IRNS : registered_as
    VOUCHERS ||--o| EWAY_BILLS : dispatched_by
    LEDGER_ACCOUNTS ||--o{ JOURNAL_LINES : debited_credited
    NUMBERING_SERIES ||--o{ VOUCHERS : numbers
```

```sql
CREATE TYPE voucher_kind AS ENUM (
  'sales_invoice','bill_of_supply','export_invoice',
  'credit_note','debit_note','delivery_challan','quotation','proforma',
  'purchase_bill','purchase_return',
  'receipt','payment','contra','journal',
  'stock_journal','stock_transfer',
  'depreciation','opening_balance','closing'
);

CREATE TYPE voucher_status AS ENUM ('draft','pending_approval','posted','amended','cancelled');

CREATE TABLE vouchers (
  id             UUID NOT NULL DEFAULT uuidv7(),
  company_id     UUID NOT NULL REFERENCES companies(id),
  branch_id      UUID,
  financial_year_id UUID NOT NULL REFERENCES financial_years(id),
  kind           voucher_kind NOT NULL,
  status         voucher_status NOT NULL DEFAULT 'draft',

  series_id      UUID REFERENCES numbering_series(id),
  number         TEXT,                       -- allocated at post time, gapless
  voucher_date   DATE NOT NULL,
  due_date       DATE,

  party_id       UUID REFERENCES parties(id),
  gst_registration_id UUID REFERENCES gst_registrations(id),
  place_of_supply CHAR(2),
  is_reverse_charge BOOLEAN NOT NULL DEFAULT false,
  is_export      BOOLEAN NOT NULL DEFAULT false,
  export_type    TEXT CHECK (export_type IN ('with_lut','with_payment')),

  currency       CHAR(3) NOT NULL DEFAULT 'INR',
  exchange_rate  NUMERIC(18,6) NOT NULL DEFAULT 1,

  subtotal       NUMERIC(18,4) NOT NULL DEFAULT 0,
  discount_total NUMERIC(18,4) NOT NULL DEFAULT 0,
  tax_total      NUMERIC(18,4) NOT NULL DEFAULT 0,
  cess_total     NUMERIC(18,4) NOT NULL DEFAULT 0,
  round_off      NUMERIC(18,4) NOT NULL DEFAULT 0,
  grand_total    NUMERIC(18,4) NOT NULL DEFAULT 0,

  reference      TEXT,                       -- buyer PO number
  narration      TEXT,
  internal_note  TEXT,
  salesperson_id UUID,

  supersedes_id  UUID,                       -- amendment chain (D2)
  reversal_of_id UUID,
  import_batch_id UUID,                      -- migration rollback key

  idempotency_key TEXT,
  approved_by    UUID,
  approved_at    TIMESTAMPTZ,
  posted_at      TIMESTAMPTZ,
  posted_by      UUID,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by     UUID NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by     UUID,

  PRIMARY KEY (id, voucher_date)
) PARTITION BY RANGE (voucher_date);

-- Posted vouchers must carry a number; drafts must not.
ALTER TABLE vouchers ADD CONSTRAINT posted_has_number
  CHECK ((status <> 'posted') OR (number IS NOT NULL AND posted_at IS NOT NULL));

CREATE UNIQUE INDEX ux_voucher_number
  ON vouchers (company_id, branch_id, kind, financial_year_id, number)
  WHERE number IS NOT NULL;

CREATE UNIQUE INDEX ux_voucher_idempotency
  ON vouchers (company_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Line items (the commercial view)
CREATE TABLE voucher_lines (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id    UUID NOT NULL,
  voucher_id    UUID NOT NULL,
  voucher_date  DATE NOT NULL,
  line_no       INT NOT NULL,
  item_id       UUID REFERENCES items(id),
  description   TEXT NOT NULL,
  hsn_code      TEXT,
  uqc           CHAR(3),
  quantity      NUMERIC(18,4) NOT NULL DEFAULT 1,
  rate          NUMERIC(18,4) NOT NULL DEFAULT 0,
  discount_pct  NUMERIC(7,4) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(18,4) NOT NULL DEFAULT 0,
  taxable_value NUMERIC(18,4) NOT NULL DEFAULT 0,
  gst_rate      NUMERIC(7,4) NOT NULL DEFAULT 0,
  godown_id     UUID,
  batch_id      UUID,
  cost_centre_id UUID,
  ledger_account_id UUID,                    -- expense-ledger mode purchases
  UNIQUE (voucher_id, line_no)
);

CREATE TYPE tax_component AS ENUM ('cgst','sgst','igst','cess','tds','tcs');

CREATE TABLE line_taxes (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL,
  voucher_line_id UUID NOT NULL REFERENCES voucher_lines(id),
  component       tax_component NOT NULL,
  rate            NUMERIC(7,4) NOT NULL,
  amount          NUMERIC(18,4) NOT NULL,
  account_id      UUID NOT NULL REFERENCES ledger_accounts(id),
  UNIQUE (voucher_line_id, component)
);

-- Double-entry postings (the accounting view). Append-only.
CREATE TABLE journal_lines (
  id            UUID NOT NULL DEFAULT uuidv7(),
  company_id    UUID NOT NULL,
  voucher_id    UUID NOT NULL,
  voucher_date  DATE NOT NULL,
  line_no       INT NOT NULL,
  account_id    UUID NOT NULL REFERENCES ledger_accounts(id),
  party_id      UUID,
  cost_centre_id UUID,
  debit         NUMERIC(18,4) NOT NULL DEFAULT 0,
  credit        NUMERIC(18,4) NOT NULL DEFAULT 0,
  currency      CHAR(3) NOT NULL DEFAULT 'INR',
  narration     TEXT,
  posted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, voucher_date),
  CHECK (debit >= 0 AND credit >= 0),
  CHECK ((debit = 0) <> (credit = 0))         -- exactly one side per line
) PARTITION BY RANGE (voucher_date);
```

### 6.1 The balance invariant

The single most important constraint in the database. Application code is not trusted with it.

```sql
CREATE OR REPLACE FUNCTION assert_voucher_balanced() RETURNS TRIGGER AS $$
DECLARE diff NUMERIC(18,4);
BEGIN
  SELECT COALESCE(SUM(debit) - SUM(credit), 0) INTO diff
  FROM journal_lines
  WHERE voucher_id = COALESCE(NEW.voucher_id, OLD.voucher_id);

  IF diff <> 0 THEN
    RAISE EXCEPTION 'Unbalanced voucher %: Dr-Cr = %',
      COALESCE(NEW.voucher_id, OLD.voucher_id), diff
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- DEFERRABLE so all lines of one voucher land before the check runs.
CREATE CONSTRAINT TRIGGER trg_voucher_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_voucher_balanced();
```

### 6.2 Immutability

```sql
REVOKE UPDATE, DELETE ON journal_lines  FROM vahi_app;
REVOKE UPDATE, DELETE ON line_taxes     FROM vahi_app;
REVOKE DELETE           ON vouchers     FROM vahi_app;

-- A posted voucher may only transition status; nothing else.
CREATE OR REPLACE FUNCTION guard_posted_voucher() RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'posted' THEN
    IF NEW.status NOT IN ('amended','cancelled') THEN
      RAISE EXCEPTION 'Posted voucher % is immutable', OLD.id;
    END IF;
    IF ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*)
       AND (NEW.grand_total, NEW.voucher_date, NEW.party_id, NEW.number)
        IS DISTINCT FROM (OLD.grand_total, OLD.voucher_date, OLD.party_id, OLD.number) THEN
      RAISE EXCEPTION 'Financial fields of posted voucher % cannot change', OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_posted BEFORE UPDATE ON vouchers
  FOR EACH ROW EXECUTE FUNCTION guard_posted_voucher();
```

---

## 7. Numbering — gapless series

Rule 46 requires consecutive numbering within a financial year. A PostgreSQL `SEQUENCE` **cannot** deliver this: it does not roll back. So allocation uses a row lock inside the posting transaction.

```sql
CREATE TABLE numbering_series (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL REFERENCES companies(id),
  branch_id       UUID,
  kind            voucher_kind NOT NULL,
  financial_year_id UUID NOT NULL REFERENCES financial_years(id),
  prefix          TEXT NOT NULL DEFAULT '',      -- 'AT/26-27/'
  suffix          TEXT NOT NULL DEFAULT '',
  padding         INT  NOT NULL DEFAULT 4,
  next_number     BIGINT NOT NULL DEFAULT 1,
  reset_policy    TEXT NOT NULL DEFAULT 'fy'
                  CHECK (reset_policy IN ('fy','never','monthly')),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (company_id, branch_id, kind, financial_year_id)
);

CREATE OR REPLACE FUNCTION allocate_number(p_series UUID)
RETURNS TEXT AS $$
DECLARE s numbering_series%ROWTYPE; result TEXT;
BEGIN
  SELECT * INTO s FROM numbering_series
   WHERE id = p_series
   FOR UPDATE;                                  -- serialises concurrent posts

  result := s.prefix || lpad(s.next_number::TEXT, s.padding, '0') || s.suffix;

  UPDATE numbering_series
     SET next_number = next_number + 1
   WHERE id = p_series;

  INSERT INTO number_allocations (series_id, number, allocated_at)
  VALUES (p_series, result, now());

  RETURN result;                                -- rolls back with the transaction ⇒ no gap
END;
$$ LANGUAGE plpgsql;

CREATE TABLE number_allocations (               -- gap-detection audit trail
  id           UUID PRIMARY KEY DEFAULT uuidv7(),
  series_id    UUID NOT NULL REFERENCES numbering_series(id),
  number       TEXT NOT NULL,
  voucher_id   UUID,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (series_id, number)
);
```

A nightly job asserts that allocations per series form an unbroken run; a gap raises a compliance alert.

---

## 8. Period locking

```sql
CREATE TABLE period_locks (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id    UUID NOT NULL REFERENCES companies(id),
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

CREATE OR REPLACE FUNCTION assert_period_open() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'posted' AND EXISTS (
      SELECT 1 FROM period_locks
       WHERE company_id = NEW.company_id
         AND unlocked_at IS NULL
         AND NEW.voucher_date BETWEEN locked_from AND locked_to) THEN
    RAISE EXCEPTION 'Period containing % is locked', NEW.voucher_date;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_period_open BEFORE INSERT OR UPDATE ON vouchers
  FOR EACH ROW EXECUTE FUNCTION assert_period_open();
```

---

## 9. Compliance

```mermaid
erDiagram
    VOUCHERS ||--o| EINVOICE_IRNS : has
    VOUCHERS ||--o{ EWAY_BILLS : has
    GST_RETURNS ||--o{ GST_RETURN_SECTIONS : contains
    GST_RETURNS ||--o{ GST_FILING_ATTEMPTS : attempted
    GSTR2B_IMPORTS ||--o{ GSTR2B_DOCUMENTS : contains
    GSTR2B_DOCUMENTS ||--o| ITC_MATCHES : matched_to
    VOUCHERS ||--o| ITC_MATCHES : matched_from
```

```sql
CREATE TABLE einvoice_irns (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID NOT NULL REFERENCES companies(id),
  voucher_id     UUID NOT NULL,
  irn            CHAR(64),
  ack_no         TEXT,
  ack_date       TIMESTAMPTZ,
  signed_invoice TEXT,                       -- signed JWT from IRP
  signed_qr      TEXT,
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','generated','failed','cancelled')),
  error_code     TEXT,
  error_message  TEXT,
  attempts       INT NOT NULL DEFAULT 0,
  cancellable_until TIMESTAMPTZ,             -- ack_date + 24h
  cancelled_at   TIMESTAMPTZ,
  cancel_reason  TEXT,
  provider       TEXT NOT NULL,              -- 'nic' | 'gsp_x'
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, voucher_id),
  UNIQUE (irn)
);

CREATE TABLE eway_bills (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL REFERENCES companies(id),
  voucher_id      UUID NOT NULL,
  ewb_number      TEXT,
  from_pincode    TEXT, from_place TEXT, from_state CHAR(2),
  to_pincode      TEXT, to_place   TEXT, to_state   CHAR(2),
  transport_mode  TEXT CHECK (transport_mode IN ('road','rail','air','ship')),
  vehicle_number  TEXT,
  transporter_gstin CHAR(15),
  transporter_doc_no TEXT,
  distance_km     INT,
  valid_from      TIMESTAMPTZ,
  valid_until     TIMESTAMPTZ,
  extended_count  INT NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','active','delivered','expired','cancelled','failed')),
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ewb_number)
);

-- As built (session 16): not created. GSTR-1 and 3B are worked out from posted
-- vouchers on every read, and closing a filed period uses ledger.period_locks.
-- This table is needed once Vahi files through a GSP and must keep the ARN.
CREATE TABLE gst_returns (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL REFERENCES companies(id),
  gst_registration_id UUID NOT NULL REFERENCES gst_registrations(id),
  return_type     TEXT NOT NULL CHECK (return_type IN ('GSTR1','GSTR3B','GSTR9','GSTR9C','CMP08')),
  period_start    DATE NOT NULL,
  period_end      DATE NOT NULL,
  due_date        DATE NOT NULL,
  version         INT NOT NULL DEFAULT 1,     -- revisions create new versions (D2)
  status          TEXT NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','validated','pending_approval','submitting','filed','failed')),
  computed_payload JSONB,
  filed_payload   JSONB,                      -- exactly what went to the portal
  arn             TEXT,
  acknowledgement JSONB,
  filed_at        TIMESTAMPTZ,
  prepared_by     UUID,
  approved_by     UUID,                       -- maker–checker: MUST differ from prepared_by
  approved_at     TIMESTAMPTZ,
  UNIQUE (gst_registration_id, return_type, period_start, version),
  CHECK (approved_by IS NULL OR approved_by <> prepared_by)
);

CREATE TABLE gstr2b_imports (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL,
  gst_registration_id UUID NOT NULL,
  period_start    DATE NOT NULL,
  raw_payload     JSONB NOT NULL,             -- immutable portal snapshot
  document_count  INT NOT NULL,
  imported_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (gst_registration_id, period_start, imported_at)
);

CREATE TABLE gstr2b_documents (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id      UUID NOT NULL,
  import_id       UUID NOT NULL REFERENCES gstr2b_imports(id),
  supplier_gstin  CHAR(15) NOT NULL,
  supplier_name   TEXT,
  document_number TEXT NOT NULL,
  document_date   DATE NOT NULL,
  document_type   TEXT NOT NULL,
  taxable_value   NUMERIC(18,4) NOT NULL,
  igst NUMERIC(18,4) NOT NULL DEFAULT 0,
  cgst NUMERIC(18,4) NOT NULL DEFAULT 0,
  sgst NUMERIC(18,4) NOT NULL DEFAULT 0,
  cess NUMERIC(18,4) NOT NULL DEFAULT 0,
  itc_available   BOOLEAN NOT NULL DEFAULT true
);

CREATE TYPE itc_match_state AS ENUM
  ('matched','mismatched','not_in_2b','not_in_books','deferred');

CREATE TABLE itc_matches (
  id                 UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id         UUID NOT NULL,
  period_start       DATE NOT NULL,
  voucher_id         UUID,                     -- purchase bill in books
  gstr2b_document_id UUID REFERENCES gstr2b_documents(id),
  state              itc_match_state NOT NULL,
  mismatched_fields  TEXT[],                   -- 'taxable_value','date','number'
  value_difference   NUMERIC(18,4),
  itc_status         TEXT NOT NULL DEFAULT 'claimable'
                     CHECK (itc_status IN ('claimable','on_hold','reversed')),
  itc_amount         NUMERIC(18,4) NOT NULL DEFAULT 0,
  resolution_note    TEXT,
  resolved_by        UUID,
  matched_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (voucher_id IS NOT NULL OR gstr2b_document_id IS NOT NULL)
);
```

---

## 10. Banking, inventory, assets

```sql
-- Own bank and cash accounts
CREATE TABLE bank_accounts (
  id                 UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id         UUID NOT NULL REFERENCES companies(id),
  ledger_account_id  UUID NOT NULL REFERENCES ledger_accounts(id),
  display_name       TEXT NOT NULL,                 -- 'HDFC Bank — Current'
  account_number_enc BYTEA,
  account_number_last4 CHAR(4),
  ifsc               TEXT,
  account_type       TEXT CHECK (account_type IN ('current','savings','cc','od','cash')),
  upi_id             TEXT,
  connection_id      UUID,                          -- feed connection, if any
  is_default_collection BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE bank_connections (
  id                UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id        UUID NOT NULL,
  provider          TEXT NOT NULL,                  -- 'aa_sahamati','hdfc',…
  credentials_enc   BYTEA NOT NULL,                 -- tenant-key encrypted (SEC-6.3)
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','expired','revoked','error')),
  last_synced_at    TIMESTAMPTZ,
  consent_expires_at TIMESTAMPTZ
);

CREATE TABLE bank_transactions (
  id             UUID NOT NULL DEFAULT uuidv7(),
  company_id     UUID NOT NULL,
  bank_account_id UUID NOT NULL REFERENCES bank_accounts(id),
  txn_date       DATE NOT NULL,
  value_date     DATE,
  narration      TEXT NOT NULL,
  reference      TEXT,
  external_id    TEXT NOT NULL,                     -- bank-side unique id
  amount         NUMERIC(18,4) NOT NULL,            -- signed: + credit, − debit
  running_balance NUMERIC(18,4),
  category       TEXT,                              -- auto-categorised
  category_source TEXT CHECK (category_source IN ('rule','model','manual')),
  reconciled_at  TIMESTAMPTZ,
  PRIMARY KEY (id, txn_date),
  UNIQUE (bank_account_id, external_id)             -- re-import creates no duplicates
) PARTITION BY RANGE (txn_date);

CREATE TABLE reconciliation_matches (
  id                  UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id          UUID NOT NULL,
  bank_transaction_id UUID NOT NULL,
  voucher_id          UUID,
  confidence          NUMERIC(5,2),
  match_source        TEXT CHECK (match_source IN ('rule','model','manual')),
  accepted_by         UUID,
  accepted_at         TIMESTAMPTZ,
  unmatched_at        TIMESTAMPTZ,
  unmatch_reason      TEXT
);

-- Inventory
CREATE TABLE godowns (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id UUID NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, address JSONB,
  UNIQUE (company_id, name)
);

CREATE TABLE item_batches (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id UUID NOT NULL,
  item_id    UUID NOT NULL REFERENCES items(id),
  batch_no   TEXT NOT NULL,
  mfg_date   DATE, expiry_date DATE,
  UNIQUE (item_id, batch_no)
);

CREATE TABLE stock_movements (
  id            UUID NOT NULL DEFAULT uuidv7(),
  company_id    UUID NOT NULL,
  voucher_id    UUID NOT NULL,
  voucher_date  DATE NOT NULL,
  item_id       UUID NOT NULL REFERENCES items(id),
  godown_id     UUID REFERENCES godowns(id),
  batch_id      UUID REFERENCES item_batches(id),
  quantity      NUMERIC(18,4) NOT NULL,        -- signed: + in, − out
  rate          NUMERIC(18,4) NOT NULL,
  value         NUMERIC(18,4) NOT NULL,
  valuation_method TEXT NOT NULL,
  PRIMARY KEY (id, voucher_date)
) PARTITION BY RANGE (voucher_date);

-- Fixed assets: Income-tax Act block model + Companies Act useful life
--
-- AS BUILT (2026-12-23) this is simpler, and the migration
-- 20261223000100_fixed_assets is the reference. There is no asset_blocks table:
-- rates and lives are law, not company data, so they live in code
-- (modules/assets/domain/catalogue.ts) with their sources. Runs are Companies
-- Act only, because income-tax depreciation is calculated and never posted.
CREATE TABLE asset_blocks (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id    UUID NOT NULL REFERENCES companies(id),
  name          TEXT NOT NULL,                 -- 'Motor vehicles (commercial)'
  it_section    TEXT NOT NULL,                 -- 'III (ii)'
  it_rate       NUMERIC(7,4) NOT NULL,         -- 0.30
  companies_act_life_years NUMERIC(6,2),
  ledger_account_id UUID REFERENCES ledger_accounts(id)
);

CREATE TABLE assets (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID NOT NULL,
  block_id       UUID NOT NULL REFERENCES asset_blocks(id),
  name           TEXT NOT NULL,
  identifier     TEXT,                         -- vehicle no, serial
  acquired_on    DATE NOT NULL,
  put_to_use_on  DATE,                         -- drives the 180-day rule
  cost           NUMERIC(18,4) NOT NULL,
  salvage_value  NUMERIC(18,4) NOT NULL DEFAULT 0,
  disposed_on    DATE,
  disposal_value NUMERIC(18,4)
);

CREATE TABLE depreciation_runs (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID NOT NULL,
  financial_year_id UUID NOT NULL,
  period_start   DATE NOT NULL, period_end DATE NOT NULL,
  basis          TEXT NOT NULL CHECK (basis IN ('income_tax','companies_act')),
  voucher_id     UUID,                         -- the posting it produced
  status         TEXT NOT NULL DEFAULT 'draft'
                 CHECK (status IN ('draft','posted','reversed')),
  run_by         UUID, run_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE depreciation_lines (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  run_id          UUID NOT NULL REFERENCES depreciation_runs(id),
  block_id        UUID REFERENCES asset_blocks(id),
  asset_id        UUID REFERENCES assets(id),
  opening_wdv     NUMERIC(18,4) NOT NULL,
  additions       NUMERIC(18,4) NOT NULL DEFAULT 0,
  deductions      NUMERIC(18,4) NOT NULL DEFAULT 0,
  depreciation    NUMERIC(18,4) NOT NULL,
  additional_depreciation NUMERIC(18,4) NOT NULL DEFAULT 0,   -- s.32(1)(iia)
  closing_wdv     NUMERIC(18,4) NOT NULL
);
```

---

## 11. Platform tables

```sql
-- Hash-chained, append-only audit log (SEC-7.2)
CREATE TABLE audit_log (
  id            BIGSERIAL PRIMARY KEY,
  company_id    UUID,
  organization_id UUID,
  actor_user_id UUID,
  actor_role    TEXT,
  on_behalf_of_org UUID,                   -- practice acting for a client
  action        TEXT NOT NULL,             -- 'invoice.post','role.grant','export.run'
  entity_type   TEXT NOT NULL,
  entity_id     UUID,
  before_state  JSONB,
  after_state   JSONB,
  ip            INET,
  user_agent    TEXT,
  request_id    TEXT,
  occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  prev_hash     BYTEA,
  record_hash   BYTEA NOT NULL
);

REVOKE UPDATE, DELETE ON audit_log FROM vahi_app;
CREATE INDEX ix_audit_company_time ON audit_log (company_id, occurred_at DESC);
CREATE INDEX ix_audit_entity       ON audit_log (entity_type, entity_id);

-- Transactional outbox (Architecture §7.2)
CREATE TABLE outbox_events (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID,
  aggregate_type TEXT NOT NULL,
  aggregate_id   UUID NOT NULL,
  event_type     TEXT NOT NULL,
  event_version  INT  NOT NULL DEFAULT 1,
  payload        JSONB NOT NULL,
  occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at   TIMESTAMPTZ,
  attempts       INT NOT NULL DEFAULT 0,
  last_error     TEXT
);
CREATE INDEX ix_outbox_unpublished ON outbox_events (occurred_at)
  WHERE published_at IS NULL;

CREATE TABLE documents (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID NOT NULL REFERENCES companies(id),
  storage_key    TEXT NOT NULL,               -- tenant-namespaced object key
  filename       TEXT NOT NULL,
  content_type   TEXT NOT NULL,
  byte_size      BIGINT NOT NULL,
  checksum_sha256 BYTEA NOT NULL,
  encryption_key_id TEXT NOT NULL,
  scanned_at     TIMESTAMPTZ,
  scan_result    TEXT CHECK (scan_result IN ('clean','infected','error')),
  uploaded_by    UUID NOT NULL,
  uploaded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  retain_until   DATE
);

CREATE TABLE document_links (
  document_id  UUID NOT NULL REFERENCES documents(id),
  entity_type  TEXT NOT NULL,
  entity_id    UUID NOT NULL,
  link_kind    TEXT,                          -- 'po','lr','einvoice_pdf','statement'
  PRIMARY KEY (document_id, entity_type, entity_id)
);

CREATE TABLE integration_credentials (
  id             UUID PRIMARY KEY DEFAULT uuidv7(),
  company_id     UUID NOT NULL,
  integration_key TEXT NOT NULL,              -- 'gsp_primary','nic_irp','hdfc'
  gst_registration_id UUID,
  credentials_enc BYTEA NOT NULL,             -- write-only from UI (F14 AC5)
  token_expires_at TIMESTAMPTZ,
  status         TEXT NOT NULL DEFAULT 'active',
  rotated_at     TIMESTAMPTZ,
  UNIQUE (company_id, integration_key, gst_registration_id)
);

CREATE TABLE portal_call_log (                -- statutory + forensic retention
  id            BIGSERIAL PRIMARY KEY,
  company_id    UUID,
  integration_key TEXT NOT NULL,
  endpoint      TEXT NOT NULL,
  idempotency_key TEXT,
  request_body  JSONB,                        -- credentials redacted at write
  response_body JSONB,
  status_code   INT,
  duration_ms   INT,
  attempt       INT NOT NULL DEFAULT 1,
  called_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE plans (
  id          UUID PRIMARY KEY DEFAULT uuidv7(),
  key         TEXT NOT NULL UNIQUE,           -- starter | growth | business | enterprise
  name        TEXT NOT NULL,
  price_monthly NUMERIC(18,4),
  price_yearly  NUMERIC(18,4),
  entitlements  JSONB NOT NULL                -- {gstins:3, users:8, features:[…]}
);

CREATE TABLE subscriptions (
  id              UUID PRIMARY KEY DEFAULT uuidv7(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  plan_id         UUID NOT NULL REFERENCES plans(id),
  billing_cycle   TEXT NOT NULL CHECK (billing_cycle IN ('monthly','yearly')),
  status          TEXT NOT NULL
                  CHECK (status IN ('trialing','active','past_due','read_only','cancelled')),
  trial_ends_at   TIMESTAMPTZ,
  current_period_start DATE,
  current_period_end   DATE,
  addon_gstins    INT NOT NULL DEFAULT 0,
  read_only_until DATE                        -- 90-day export window after trial
);
```

---

## 12. Row-level security

Applied to **every** table carrying `company_id`.

```sql
ALTER TABLE vouchers      ENABLE ROW LEVEL SECURITY;
ALTER TABLE vouchers      FORCE  ROW LEVEL SECURITY;   -- applies to the table owner too

CREATE POLICY tenant_isolation ON vouchers
  USING      (company_id = current_setting('app.company_id', true)::uuid)
  WITH CHECK (company_id = current_setting('app.company_id', true)::uuid);

-- Read-only auditor / practice role: SELECT only, same isolation
CREATE POLICY tenant_read ON vouchers
  FOR SELECT TO vahi_readonly
  USING (company_id = current_setting('app.company_id', true)::uuid);
```

**Session setup, per transaction, from the verified token only:**

```sql
BEGIN;
  SET LOCAL app.company_id = '…';   -- from the token claim, NEVER a request parameter
  SET LOCAL app.user_id    = '…';
  -- work
COMMIT;
```

**Hard rules**

1. `vahi_app` is neither superuser nor table owner, so it cannot bypass RLS.
2. Connection-pool checkout runs `DISCARD ALL`, so scope cannot bleed between tenants on a reused connection.
3. `current_setting(..., true)` returns NULL when unset, and NULL never equals a UUID — an unscoped query returns **zero rows** rather than everything. Fail-closed by construction.
4. A negative test asserts zero cross-tenant rows on every table; it is a release gate.

---

## 13. Field-level encryption

| Field | Table | Why |
|---|---|---|
| `credentials_enc` | `integration_credentials` | Portal and bank credentials — highest-value target |
| `credentials_enc` | `bank_connections` | Feed access tokens |
| `account_number_enc` | `party_bank_accounts`, `bank_accounts` | Payment fraud exposure |
| `pan` | `companies`, `parties` | Statutory identifier, DPDP personal data |
| `phone`, `mfa_secret` | `users` | Account-takeover vector |
| `signed_invoice` | `einvoice_irns` | Contains full invoice content |

Encryption is envelope-based (Architecture §11.3): per-tenant DEK, KMS-wrapped. Lookups on encrypted columns use blind indexes:

```sql
-- pan_bidx = HMAC-SHA256(tenant_index_key, normalize(pan))
CREATE INDEX ix_parties_pan_bidx ON parties (company_id, pan_bidx);
```

This gives exact-match lookup without ever decrypting a column in a scan. Range and prefix queries on encrypted fields are deliberately unsupported — the leakage is not worth the convenience.

---

## 14. Indexing

```sql
-- Voucher lists (the busiest screens: Invoices, Purchases)
CREATE INDEX ix_vouchers_list ON vouchers
  (company_id, kind, status, voucher_date DESC) INCLUDE (number, party_id, grand_total);

-- Party ledger + statements
CREATE INDEX ix_journal_account ON journal_lines
  (company_id, account_id, voucher_date) INCLUDE (debit, credit);
CREATE INDEX ix_journal_party   ON journal_lines
  (company_id, party_id, voucher_date) WHERE party_id IS NOT NULL;

-- Receivables ageing
CREATE INDEX ix_vouchers_due ON vouchers (company_id, party_id, due_date)
  WHERE status = 'posted' AND kind IN ('sales_invoice','debit_note');

-- 2B matching
CREATE INDEX ix_2b_match_key ON gstr2b_documents
  (company_id, supplier_gstin, document_number, document_date);
CREATE INDEX ix_purchase_match_key ON vouchers
  (company_id, party_id, number, voucher_date) WHERE kind = 'purchase_bill';

-- Compliance dashboards
CREATE INDEX ix_ewb_expiring ON eway_bills (company_id, valid_until)
  WHERE status = 'active';
CREATE INDEX ix_irn_pending  ON einvoice_irns (company_id, created_at)
  WHERE status IN ('pending','failed');

-- ⌘K search
CREATE INDEX ix_parties_search ON parties
  USING gin (to_tsvector('simple', name || ' ' || COALESCE(gstin,'')));
CREATE INDEX ix_items_search ON items
  USING gin (to_tsvector('simple', sku || ' ' || name || ' ' || COALESCE(hsn_code,'')));
```

**Rules.** Every tenant-table index leads with `company_id` so RLS predicates are index-usable. Partial indexes are preferred over filtering wide indexes. Any query on a partitioned table needs a reviewed plan before merge.

---

## 15. Partitioning and retention

| Table | Partitioning | Rationale |
|---|---|---|
| `vouchers` | RANGE on `voucher_date`, one partition per financial year | Every query is FY-scoped; old years are read-only and can move to cheaper storage |
| `journal_lines` | RANGE on `voucher_date`, per FY | The largest table; 500M rows projected at 24 months |
| `stock_movements` | RANGE on `voucher_date`, per FY | Same access shape |
| `bank_transactions` | RANGE on `txn_date`, per year | Reconciliation works on recent data |
| `audit_log` | RANGE on `occurred_at`, per quarter | 8-year retention, mostly never read |
| `portal_call_log` | RANGE on `called_at`, per month | High volume, short hot window |

Partition creation is automated three months ahead. Closed-FY partitions become read-only after year-end closing.

| Data | Retention | Basis |
|---|---|---|
| Financial records, audit log | 8 years minimum | Companies Act / GST statute |
| Filed returns, ARN, portal payloads | 8 years | Statutory |
| Portal call log | 8 years (compressed after 1 year) | Forensics + statute |
| Import source files | 30 days | Minimisation (F3 AC6) |
| Session and OTP records | 90 days | Security investigation window |
| Read models | Rebuildable, no retention obligation | Derived |
| Cancelled trial data | Read-only 90 days, then deleted on request | Contract |

---

## 16. Read models

```sql
CREATE MATERIALIZED VIEW mv_trial_balance AS
SELECT j.company_id, j.account_id, fy.id AS financial_year_id,
       SUM(j.debit) AS total_debit, SUM(j.credit) AS total_credit,
       SUM(j.debit) - SUM(j.credit) AS balance
FROM journal_lines j
JOIN financial_years fy
  ON fy.company_id = j.company_id
 AND j.voucher_date BETWEEN fy.starts_on AND fy.ends_on
GROUP BY 1,2,3;

CREATE MATERIALIZED VIEW mv_receivables_ageing AS
SELECT v.company_id, v.party_id,
       SUM(v.grand_total) FILTER (WHERE v.due_date >= CURRENT_DATE)                        AS not_due,
       SUM(v.grand_total) FILTER (WHERE CURRENT_DATE - v.due_date BETWEEN 1  AND 30)       AS d_1_30,
       SUM(v.grand_total) FILTER (WHERE CURRENT_DATE - v.due_date BETWEEN 31 AND 60)       AS d_31_60,
       SUM(v.grand_total) FILTER (WHERE CURRENT_DATE - v.due_date > 60)                    AS d_60_plus,
       SUM(v.grand_total)                                                                   AS total
FROM vouchers v
WHERE v.status = 'posted' AND v.kind IN ('sales_invoice','debit_note')
GROUP BY 1,2;
```

Others: `mv_pl_summary`, `mv_cashflow_monthly`, `mv_stock_position`, `mv_gst_summary`, `mv_top_items`, `mv_practice_client_status`.

**Refresh.** Event-driven and incremental from the outbox, with `REFRESH MATERIALIZED VIEW CONCURRENTLY` as a scheduled backstop. Staleness is bounded at 60 s and surfaced as an as-of timestamp on every screen (technical_req TR-4.4.2).

**The invariant check that matters most**, run nightly per company — a non-zero result is a P1:

```sql
SELECT company_id, SUM(debit) - SUM(credit) AS diff
FROM journal_lines GROUP BY company_id HAVING SUM(debit) <> SUM(credit);
```

---

## 17. Reference data

Seeded and versioned, never hard-coded in application code (principle D5, TR-3.2.3):

| Dataset | Contents | Update path |
|---|---|---|
| `state_codes` | 37 GST state and UT codes | Rare, migration |
| `hsn_codes` | CBIC tariff, chapter-wise | Annual budget release |
| `hsn_tax_rates` | Effective-dated GST + cess per HSN | Data release on notification, no deploy |
| `uqc_codes` | Portal-accepted unit codes | Rare |
| `asset_block_rates` | IT Act §32 blocks and rates | Finance Act, annual |
| `schedule2_lives` | Companies Act useful lives | Rare |
| `tds_sections` | 194Q, 194C, 194J with thresholds | Finance Act, annual |
| `default_chart_of_accounts` | Templates per entity type and industry | Product-managed |
| `return_calendar` | Due dates by return type and frequency | Annual, plus extension notifications |

A GST rate change ships as rows in `hsn_tax_rates` with an `effective_from` date. No code release, no downtime, and historical vouchers keep the rate that applied on their date — which is exactly what an assessment will ask for.

---

## 18. Migration strategy

- Forward-only, reviewed migrations; one logical change per file; every migration has a tested rollback.
- **Expand → migrate → contract** across three releases, so application versions N and N+1 both run against the schema at all times.
- No migration may hold a table lock beyond 2 s in production. Adding a column with a default, creating an index, or adding a constraint uses the non-blocking form (`CREATE INDEX CONCURRENTLY`, `NOT VALID` then `VALIDATE`).
- Data backfills run as chunked background jobs, never inside a migration transaction.
- Migrations deploy ahead of application code (Architecture §13).
- Every migration is tested against a production-sized anonymised snapshot in staging before production.

---

## 19. Open items for the data owner

1. Multi-currency: if Global mode becomes real books rather than presentation, `journal_lines` needs `base_amount` alongside `amount` plus a revaluation voucher kind. Decide before R5 — retrofitting it after volume exists is expensive.
2. Cost centres: currently a nullable column on lines. If dimensional reporting grows, promote to a proper dimension table with an allocation model.
3. `audit_log` uses `BIGSERIAL` for cheap chain ordering while every other table uses UUID v7. Deliberate, but confirm it does not complicate cross-region DR ordering.
4. Practice-scope RLS: whether a practice session sets `app.company_id` per client (simple, current design) or uses a claims array (fewer round trips, more complex policy). Current design chosen for auditability.
