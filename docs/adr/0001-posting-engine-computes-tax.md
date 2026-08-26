# ADR-0001 — The posting engine calls the tax engine directly

| | |
|---|---|
| Status | Accepted |
| Date | 2026-08-26 |
| Supersedes | — |
| Affects | `ledger`, `tax-engine`, `billing`, `purchases` |

## Context

Architecture.md §5 draws the tax-engine edges as `billing → tax-engine`,
`purchases → tax-engine` and `gst-compliance → tax-engine`. There is no
`ledger → tax-engine` edge, and rule 5 states that any edge not in the diagram
requires an ADR. This is that ADR.

The implementation puts GST computation inside `PostingEngine.buildContext`,
which means `ledger` imports `tax-engine/contracts`. CI (`MOD-5`) flagged it,
as designed.

The alternative is to keep the drawn edges: each `VoucherTypeDefinition` — which
lives in `billing`, `purchases` and so on — computes its own taxes and hands the
engine a finished `PostingContext`.

## Decision

The posting engine computes tax centrally, and the `ledger → tax-engine` edge is
permitted.

## Why

**Consistency is the point of a tax engine.** If each voucher type computes its
own tax, then a sales invoice, an export invoice, a credit note and a purchase
bill each contain their own call into the calculator, with their own decisions
about rounding, about which account each component posts to, and about what
happens when a line is inclusive of tax. Those four implementations will agree
on the day they are written and will drift afterwards. The drift shows up as a
GSTR-1 that does not reconcile with the books, months later, and the cause is
five lines in one document type that nobody compared against the other three.

**The coupling it introduces is close to zero.** `tax-engine` is pure: no
database, no clock, no I/O, no state, and Architecture §5 rule 3 already forbids
it from depending on anything. Depending on a pure function module cannot create
a cycle, cannot create a transaction-scope problem, and cannot make `ledger`
harder to test — the tax engine's own tests run in eleven milliseconds.

**It keeps the extension point honest.** TR-3.2.2 requires that a new voucher
type need only implement `VoucherTypeDefinition` and register. If tax
computation lived in the voucher type, every new document type would have to
re-derive intra-versus-inter-state logic, the CGST/SGST split, cess handling and
round-off. In practice that guarantees new types get it subtly wrong. With the
engine computing tax, a new type declares `taxProfile: 'outward' | 'inward' |
'none'` and receives a computed `PostingContext` — which is what makes the
half-day claim in TR-3.2.2 true rather than aspirational.

## Consequences

- `.dependency-cruiser.cjs` permits `ledger → tax-engine` and only that edge;
  `ledger` still may not reach any other domain module, and CI still enforces it.
- Voucher types cannot express a bespoke tax treatment by writing their own
  calculation. If one ever genuinely needs to, the escape hatch is to extend
  `taxProfile` in `tax-engine`, where the change is visible to everyone, rather
  than to fork the logic into one document type.
- `tax-engine` must stay pure. If it ever needs to read effective-dated rates
  from the database, the read moves to the caller and the rates are passed in as
  parameters — otherwise this ADR's reasoning stops holding and the edge should
  be revisited.
