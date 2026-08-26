-- ===========================================================================
-- 0009 — allocations: which receipt settles which invoice
--
-- database.md's ERD names ALLOCATIONS but gives no DDL, so this is a design
-- decision. The one that matters:
--
--   **An allocation is not a posting.**
--
-- A receipt debits the bank and credits the customer whatever it is later
-- applied to. The allocation records only *which invoices it clears*. That
-- separation is why an allocation can be undone and redone freely — moving a
-- receipt from one invoice to another does not touch the ledger, so it cannot
-- unbalance it — while the journal lines underneath stay append-only.
--
-- Get this wrong and every re-allocation becomes a journal correction, which is
-- how a month's books end up with forty reversal entries nobody can read.
-- ===========================================================================

CREATE TABLE ledger.allocations (
  id                UUID PRIMARY KEY DEFAULT public.uuidv7(),
  company_id        UUID NOT NULL REFERENCES platform.companies(id),

  -- The settling document: a receipt, or a payment.
  settlement_id     UUID NOT NULL,
  settlement_date   DATE NOT NULL,

  -- The settled document: an invoice, or a bill.
  settled_id        UUID NOT NULL,
  settled_date      DATE NOT NULL,

  amount            NUMERIC(18,4) NOT NULL CHECK (amount > 0),

  allocated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  allocated_by      UUID NOT NULL,

  FOREIGN KEY (settlement_id, settlement_date)
    REFERENCES ledger.vouchers (id, voucher_date),
  FOREIGN KEY (settled_id, settled_date)
    REFERENCES ledger.vouchers (id, voucher_date),

  -- One line per pair. Applying more of the same receipt to the same invoice is
  -- an amendment of the existing row, not a second one, so "how much of this
  -- receipt went to that invoice" always has a single answer.
  UNIQUE (settlement_id, settled_id)
);

CREATE INDEX ix_allocations_settled    ON ledger.allocations (company_id, settled_id);
CREATE INDEX ix_allocations_settlement ON ledger.allocations (company_id, settlement_id);

ALTER TABLE ledger.allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger.allocations FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON ledger.allocations
  USING      (company_id = platform.current_company())
  WITH CHECK (company_id = platform.current_company());

CREATE POLICY tenant_read ON ledger.allocations
  FOR SELECT TO vahi_readonly
  USING (company_id = platform.current_company());

GRANT SELECT, INSERT, UPDATE, DELETE ON ledger.allocations TO vahi_app;
GRANT SELECT ON ledger.allocations TO vahi_readonly;

-- ---------------------------------------------------------------------------
-- Over-allocation must be impossible.
--
-- Applying more to an invoice than it is worth makes it show as over-paid and
-- drives the receivables figure negative — and a negative receivable is the
-- kind of number that gets noticed in an audit and cannot be explained. The
-- application checks this too; the database is what makes the check true.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.assert_allocation_within_document() RETURNS TRIGGER AS $$
DECLARE
  doc_total    NUMERIC(18,4);
  allocated    NUMERIC(18,4);
  doc_number   TEXT;
BEGIN
  -- The settled side: an invoice cannot be settled beyond its value.
  SELECT grand_total, number INTO doc_total, doc_number
    FROM ledger.vouchers
   WHERE id = NEW.settled_id AND voucher_date = NEW.settled_date;

  SELECT COALESCE(SUM(amount), 0) INTO allocated
    FROM ledger.allocations
   WHERE settled_id = NEW.settled_id
     AND id <> NEW.id;

  IF allocated + NEW.amount > doc_total THEN
    RAISE EXCEPTION
      'Allocating % to % would exceed its value: % already applied against a total of %',
      NEW.amount, COALESCE(doc_number, NEW.settled_id::TEXT), allocated, doc_total
      USING ERRCODE = 'check_violation';
  END IF;

  -- The settling side: a receipt cannot pay out more than it brought in.
  SELECT grand_total, number INTO doc_total, doc_number
    FROM ledger.vouchers
   WHERE id = NEW.settlement_id AND voucher_date = NEW.settlement_date;

  SELECT COALESCE(SUM(amount), 0) INTO allocated
    FROM ledger.allocations
   WHERE settlement_id = NEW.settlement_id
     AND id <> NEW.id;

  IF allocated + NEW.amount > doc_total THEN
    RAISE EXCEPTION
      'Receipt % is worth % and % is already applied; cannot apply a further %',
      COALESCE(doc_number, NEW.settlement_id::TEXT), doc_total, allocated, NEW.amount
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_allocation_within_document
  BEFORE INSERT OR UPDATE ON ledger.allocations
  FOR EACH ROW EXECUTE FUNCTION ledger.assert_allocation_within_document();

-- ---------------------------------------------------------------------------
-- Only posted documents can settle or be settled.
--
-- A draft has no number and no journal; allocating against one would claim an
-- invoice was paid before it existed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.assert_allocation_posted() RETURNS TRIGGER AS $$
DECLARE unposted INT;
BEGIN
  SELECT count(*) INTO unposted
    FROM ledger.vouchers
   WHERE (id = NEW.settled_id    AND voucher_date = NEW.settled_date)
      OR (id = NEW.settlement_id AND voucher_date = NEW.settlement_date)
     AND status <> 'posted';

  IF EXISTS (
    SELECT 1 FROM ledger.vouchers
     WHERE ((id = NEW.settled_id AND voucher_date = NEW.settled_date)
         OR (id = NEW.settlement_id AND voucher_date = NEW.settlement_date))
       AND status <> 'posted'
  ) THEN
    RAISE EXCEPTION 'Only posted documents can be allocated'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_allocation_posted
  BEFORE INSERT OR UPDATE ON ledger.allocations
  FOR EACH ROW EXECUTE FUNCTION ledger.assert_allocation_posted();

-- ---------------------------------------------------------------------------
-- What is still owed on a document.
--
-- One definition, used by the ageing report, the party statement and the
-- receipt screen alike — so they cannot disagree about whether an invoice is
-- paid.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ledger.outstanding(p_voucher UUID, p_date DATE)
RETURNS NUMERIC(18,4) AS $$
  SELECT v.grand_total - COALESCE(
           (SELECT SUM(a.amount) FROM ledger.allocations a WHERE a.settled_id = p_voucher),
           0)
    FROM ledger.vouchers v
   WHERE v.id = p_voucher AND v.voucher_date = p_date;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION ledger.outstanding(UUID, DATE) TO vahi_app, vahi_readonly;
