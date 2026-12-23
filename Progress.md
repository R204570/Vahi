# Vahi — progress

Where the build stands against [PRD.md](PRD.md), [technical_req.md](technical_req.md),
[Architecture.md](Architecture.md) and [database.md](database.md).

Updated at the end of every working session, alongside [issues.md](issues.md).
Where the two disagree, issues.md is the more current — this file is the map,
that one is the list.

**Last updated:** 2026-12-23 (session 16)

| | |
|---|---|
| Release target | **R1 — Books that balance** |
| R1 exit criterion | *A CA can audit a month of entries and the trial balance ties* |
| Status against it | **Met.** A month of sales, purchases and receipts posts, settles and ties; the profit and loss account, the balance sheet and receivables ageing all read from that same ledger. A CA can audit the month and the trial balance ties. |

---

## 1. The one-line summary

A visitor can reach the landing page, sign up, set up a company with a verified
GSTIN, add a customer and an item, and post a GST invoice that lands in a real
double-entry ledger — entirely through the browser. Everything that makes that
ledger trustworthy is enforced by the database rather than by application code,
and each of those guarantees has a test that tries to break it.

A full cycle now works: raise an invoice, record the supplier bill behind it,
receive the money, watch the receivable fall and the cash rise — with the trial
balance tying at every step.

The statements read from that same ledger: a profit and loss account, a balance
sheet that balances because the result for the year sits inside equity, and a
receivables ageing that says who to telephone this afternoon.

---

## 2. Verification, at a glance

Every number here is produced by a command, not by counting by hand.

| Gate | Command | Result |
|---|---|---|
| Types | `tsc --noEmit` (api + web) | clean |
| Lint, including 5 custom constraint rules | `npm run lint` | 0 violations |
| Module boundaries (MOD-5) | `npm run boundaries` | 0 violations, 110 modules |
| Unit + integration | `npm test` | 119 passing |
| HTTP, against a running API | `npm run smoke` | 131 passing |
| Database invariants | `verify-invariants.sql` | 11 passing |
| Tenant isolation (SEC-4.4) | `verify-rls.sql` | 9 passing |

The last two matter most and are worth being precise about: they do not assert
that the code is careful. They connect as the application's own database role
and *attempt* each forbidden thing — an unbalanced voucher, an edit to a posted
invoice, a read of another tenant's row — and require it to fail.

---

## 3. Features (PRD §7)

**Built** means working end to end and covered by a test. **Partial** means
usable but incomplete, with the gap named. **Not started** is honest.

| | Feature | Status | What exists / what is missing |
|---|---|---|---|
| F1 | Marketing site | **Partial** | Landing, product, pricing, security. Missing: `gst`, `integrations`, `cas`, `contact`. The pages state only what is built; unbuilt plan features are marked as coming. Terms and privacy pages are still to be written (W11). |
| F2 | Identity and access | **Built** | Registration, sign-in, TOTP with backup codes, rotating refresh tokens with family revocation, progressive lockout, password reset, device list, the policy engine, 25 permissions across 4 modules. Missing: OIDC, WebAuthn, user invitations. |
| F3 | Onboarding and migration | **Partial** | Business and GSTIN steps, both persisting. Missing: Numbering, Import (Tally/Excel), Team, Plan — four of PRD §6.3's six steps. |
| F4 | Application shell | **Built** | Rail, breadcrumb, company switcher, theme and density toggles, keyboard shortcuts, registry-driven navigation, a drawer on phones, crossfaded page changes. Missing: the ⌘K palette is a button that does nothing. |
| F5 | Dashboard and insights | **Partial** | Layout and widget registry work; the figures are computed from live invoices. Missing: real KPI queries, the compliance calendar, insight cards. |
| F6 | Sales billing | **Built** | Invoice editor with live tax, item picker, credit notes, bills of supply, gapless numbering, the list, and a document view carrying everything Rule 46 requires — supplier GSTIN, HSN per line, place of supply, amount in words — that prints correctly. Missing: server-rendered PDF for emailing, amendment, draft editing. |
| F7 | Purchases and ITC | **Built** | Bills, returns and debit notes; input credit booked as an asset, not a liability; reverse charge books both legs, so the liability and the claim are each recorded. The supplier's own bill number is required, because GSTR-2B matches on it. Bills open to a document view of their own — leading with the input credit, and with the supplier's own number as the primary identity, because that is what GSTR-2B matches on. Payments to suppliers have their own list and screen, opened directly or from a bill. A line can be booked to stock, an expense or a fixed asset, and GST the law blocks is added to the cost instead of the credit. Missing: 2B reconciliation. |
| F8 | Parties | **Built** | Create, list, search, ledger-backed statement. Every party is a ledger account, so the statement is one query rather than a subsystem to reconcile. |
| F9 | Inventory | **Not started** | `stock_movements` is in the schema; no module. |
| F10 | Banking and reconciliation | **Not started** | — |
| F11 | GST compliance | **Partial** | GSTR-1 and GSTR-3B are prepared from posted documents, per GSTIN and per month or quarter (QRMP), with a CSV for each table; a test holds the figures to the tax accounts. A filed period can be closed, and reopened with a reason; the ledger refuses entries dated in it. Missing: filing through a GSP, the portal JSON file, IRN, e-way bills, GSTR-2B matching, amendments to an earlier period, SEZ supplies, composition returns. |
| F12 | Reports | **Built** | Trial balance, profit and loss, balance sheet and receivables ageing — all through the registry, all with CSV export, each declaring the period it measures so the controls follow. Grouped by the Schedule III heads the chart of accounts has carried since provisioning. Missing: GST registers, cash flow, the working-paper pack. |
| F13 | Fixed assets | **Built** | Register, bought on a bill, paid directly, or owned before the books began. Companies Act depreciation (straight line or reducing balance, Schedule II lives, by days) posts as one entry and can be undone. Income-tax depreciation (Income-tax Act, 2025, s.33: blocks, the 180-day rule, additional depreciation only when accepted) is worked out beside it and never posted. Sale, scrapping, undo, two reports. Missing: splitting an asset into components, revaluation, impairment. |
| F14 | Settings | **Partial** | Company details, GST registrations, document numbering and the user's own security (password, two-factor, signed-in devices). Team, roles, branches and branding are not there — see W25/W26. |
| F15 | CA practice console | **Not started** | `practice_authorizations` exists in the schema, unused. |
| F16 | Subscription | **Not started** | Plans are described on the pricing page and nowhere else. |
| F17 | Notifications | **Partial** | A `MailerPort` with a console adapter, used by password reset. No in-app notifications, no templates beyond the security ones. |
| F18 | Theming and extensibility | **Built** | Four token layers, `<Surface role>`, per-page skins, the registries. Verified by the constraint that no component file contains a raw design value. |
| F19 | AI assistance | **Not started** | Out of scope until R5. |

---

## 4. The constraints that were called binding

These were the two stated non-negotiables. They are the reason several things
above took longer than a feature-first build would have.

### Modularity (technical_req §3)

| Test | Status |
|---|---|
| MOD-1 — disable each module in turn, app still boots | **Not automated.** `DISABLED_MODULES` is implemented and the registries withdraw cleanly; nothing runs the matrix. |
| MOD-2 — add a voucher type at runtime and post it | **Passing.** A synthetic type is registered mid-test and posts through the engine unchanged. |
| MOD-3 — add a report via the registry | **Demonstrated.** Four reports now arrive through the registry, and adding the last three changed no controller, no route and no page — the index, the permission gating, the CSV export and the period controls are all generated. Still not automated as a runtime-addition test. |
| MOD-4 — apply a page skin, diff appears on one page | **Not automated.** The mechanism works; there is no visual regression harness. |
| MOD-5 — zero boundary violations | **Passing**, in CI-ready form. |
| MOD-6 — zero raw design values | **Passing.** |
| MOD-7 — swap an adapter for its sandbox | **Partial.** Every external dependency is behind a port with a working local adapter; no automated swap test. |

The dependency graph from Architecture §5 is encoded in
`.dependency-cruiser.cjs` and enforced. One edge is not in that diagram —
`ledger → tax-engine` — and it has [an ADR](docs/adr/0001-posting-engine-computes-tax.md)
explaining why, which is the process the specification prescribes.

### Security (technical_req §7)

| Layer | Status |
|---|---|
| L1 Identity | **Built** — Argon2id at spec parameters, TOTP, rotating refresh tokens, breach and pattern checks, progressive lockout, per-IP rate limits. |
| L2 Authorisation | **Built** — one policy engine, permissions declared per endpoint, an endpoint declaring none is refused. Missing: maker–checker, practice authorisations. |
| L3 Transport | **Built** — strict CSP, CORS allow-list, CSRF double-submit, `SameSite`, host-prefixed cookies in production. |
| L4 Tenant isolation | **Built and proven** — RLS `FORCE`d, the app role cannot bypass it, scope is transaction-local so it cannot bleed across a pooled connection. 10 negative tests. |
| L5 Application | **Partial** — schema validation at every boundary, no string-concatenated SQL, generic errors. Missing: file upload handling, SSRF guards (no outbound URLs yet). |
| L6 Data protection | **Partial** — envelope encryption with per-tenant keys, TOTP secrets and PANs sealed, blind indexes. Missing: company PAN, key rotation, log redaction. |
| L7 Audit | **Built** — every mutation recorded, hash-chained, no role can edit it. |
| L8/L9 Infrastructure | **Not started** — no deployment. |

---

## 5. Where the deviations are

Four choices differ from the documents. All were deliberate, and each is
implemented as adapter selection rather than as a shortcut, so reversing one is
a configuration change.

| | Running | Documents say | Reversal cost |
|---|---|---|---|
| ORM | Prisma 6 | Drizzle | Would touch every repository. |
| Queue | PostgreSQL `SKIP LOCKED` | Redis + BullMQ | One provider line in `kernel.module.ts`. |
| Cache | In-process LRU | Redis | Same. |
| Storage | Local filesystem | S3 | Same. |
| Keys | Local master key | AWS KMS | Same. |

The Prisma choice has a consequence worth restating: the things that make this
schema trustworthy have no Prisma representation, so migrations are hand-written
SQL and `schema.prisma` is only the typed client's view. `npm run db:drift`
guards the gap.

---

## 6. What R1 still needs

In the order that unblocks the most:

R1's exit criterion is met. What remains is the work that makes it usable day to
day, in the order that unblocks the most:

1. **A server-rendered PDF for emailing.** The document prints correctly from
   the browser today, which is how many small businesses actually produce one.
   Attaching it to an email needs the render worker — headless Chromium in a
   network-denied sandbox (technical_req §2) — and that is its own piece.
2. **Team and roles.** No invite, no role assignment, no removal — on either
   side. Every company is currently one user, and maker–checker (SEC-2.5)
   cannot be built until a second one can exist.
3. **R2 — compliance.** GSTR-1 and 3B are built from documents that now exist
   and tie, which is the whole reason R1 came first.

**AI HSN/SAC lookup (F19) is deliberately last** — it belongs to R5, and a
suggestion engine over a tax schedule is worth having only once the schedule
itself is trustworthy.

---

## 7. How to see it for yourself

```bash
npm install
cp .env.example .env            # fill the three key values
createdb vahi
npm run db:migrate -w @vahi/api
npm run db:seed -w @vahi/api
npm run db:test:setup

npm run dev -w @vahi/api        # :3001
npm run dev -w @vahi/web        # :5173

npm run verify:all              # the SQL suites and 167 HTTP checks
```

Then open `http://localhost:5173`, sign up, and raise an invoice. The whole path
described in §1 takes about three minutes.
