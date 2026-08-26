-- ===========================================================================
-- 0004 — let an allocation record which voucher took the number
--
-- 0002 revoked UPDATE on ledger.number_allocations so an allocated number could
-- never be rewritten. That was right, but too broad: the allocation happens
-- before the voucher row exists (the voucher needs the number to satisfy
-- posted_has_number), so the back-reference has to be filled in a moment later.
--
-- A column-level grant says exactly what is intended: the number and its
-- sequence stay immutable, and only the pointer back to the voucher may be set.
-- Gap detection reads sequence, so the audit property is untouched.
-- ===========================================================================

GRANT UPDATE (voucher_id) ON ledger.number_allocations TO vahi_app;
