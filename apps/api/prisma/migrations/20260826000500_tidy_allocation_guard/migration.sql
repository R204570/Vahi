-- ===========================================================================
-- 0010 — remove dead code from the allocation guard
--
-- 0009 left a SELECT INTO an unused variable, and the condition inside it mixed
-- AND and OR without parentheses, so it did not mean what it appeared to. It
-- had no effect — the EXISTS below did the real work — which is precisely why
-- it was worth removing: a later reader would have taken it for the check and
-- reasoned from a version of the rule that was never enforced.
-- ===========================================================================

CREATE OR REPLACE FUNCTION ledger.assert_allocation_posted() RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM ledger.vouchers
     WHERE (
             (id = NEW.settled_id    AND voucher_date = NEW.settled_date)
          OR (id = NEW.settlement_id AND voucher_date = NEW.settlement_date)
           )
       AND status <> 'posted'
  ) THEN
    RAISE EXCEPTION
      'Only posted documents can be allocated. A draft has no number and no journal, '
      'so settling one would record a payment against an invoice that does not yet exist.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
