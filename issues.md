# Vahi — open issues

The running list of known gaps, carried between work sessions. Each session:
**fix what is open here, then do the new task, then update this file.**

Entries are honest about status. "Built but not wired" means the code exists and
is tested but nothing calls it — which is worse than absent, because it looks
like a control that is present.

Legend — **P1** blocks a release · **P2** must land before real customer data ·
**P3** correctness or hygiene · **P4** nice to have.

Last reviewed: 2026-08-26 (session 12) · API: 45 routes · 105 tests · 95 HTTP checks ·
11 invariant · 9 RLS. Web: 19 routes, builds, 0 raw-design-value violations.

---

## Open

### Security — built but not wired

These are the dangerous ones. The machinery exists and passes its own tests, so
a reader would reasonably assume the control is active. It is not.

| # | P | Issue |
|---|---|---|
| S8 | **P2** | **`companies.pan` is still stored in the clear.** S1 sealed the user secrets and the party PAN, but the company PAN is only ever written by the onboarding schema, which does not yet persist it at all. Seal it when the onboarding form starts capturing it. |
| S6 | **P2** | **Maker–checker is not implemented.** SEC-2.5 — documents above a company-configured value need approval by a different user, and self-approval must be impossible. `vouchers.approved_by/approved_at` and the `pending_approval` status exist; nothing sets them. |
| S7 | **P2** | **Practice authorisations are unused.** The table and the `actingAs` field on `Principal` exist; no grant flow, no enforcement, no 60-second revocation (SEC-2.8). The CA console depends on this. |

### Correctness

| # | P | Issue |
|---|---|---|
| C4 | **P3** | **`Money.allocate` can drop remainder.** The distribution loop runs at most `shares.length` times; if the remainder exceeds one unit per share it silently keeps the rest. Cannot occur with current callers (a two-way CGST/SGST split), so it is latent rather than live. Add a guard and a property test. |
| C5 | **P3** | **Draft invoices cannot be edited or posted.** `saveDraft` writes a draft; there is no `PATCH /invoices/:id` and no `POST /invoices/:id/post`. The `?post=false` path is therefore a dead end. |
| C6 | **P3** | **`Branch.gstinId` has no Prisma relation.** The FK exists in SQL; `schema.prisma` declares the column as a bare UUID, so the relation is invisible to the client. Drift the drift-check will not catch, because Prisma sees a valid column. |

### Frontend

| # | P | Issue |
|---|---|---|
| W13 | **P3** | **Onboarding covers two steps of six.** Business and GSTIN are built and both persist. Numbering, Import, Team and Plan (PRD §6.3) are not — deliberate, since a wizard step collecting settings the product does not read yet wastes the user's time and then lies about it. |
| W14 | **P3** | **The invoice editor cannot save a draft or amend a posted invoice.** It posts, and that is all. `saveDraft` exists on the server and `?post=false` reaches it, but there is no UI and no `PATCH /invoices/:id`. |
| W3 | **P3** | **The command palette is a button that does nothing.** ⌘K is rendered in the topbar and `r.commands()` entries are collected, but nothing consumes them. The registry side is done; the dialog is not. |
| W4 | **P3** | **No dashboard widgets are registered.** `allWidgets()` is wired through to the grid and returns an empty list, so the section never renders. The extension point works; nothing extends it yet. |
| W5 | **P3** | **Dashboard KPIs are summed on the client.** Honest for now — the figures come from the same documents the Invoices page lists, so the two cannot disagree — but it fetches every invoice to add four numbers. Needs a read model (Architecture §7.1) once document counts are real. |
| W7 | **P3** | **No visual regression snapshots.** TR-3.4.7 wants every page captured in light and dark at three viewports, so a skin change shows a diff on exactly the intended page. Nothing captures them, so MOD-4 cannot be verified. |
| W9 | **P3** | **Four public pages are missing.** PRD §6.1 lists eight; home, product, pricing and security exist. `gst`, `integrations`, `cas` (for CAs) and `contact` (book a demo) do not. |
| W10 | **P3** | **The marketing statistics are invented.** "4,200+ businesses", "₹1,840 cr invoiced", "99.98% IRN success" and the testimonial on the landing page are placeholders. They must be replaced with real figures or removed before the site is public — an accounting product that overstates on its own landing page has a credibility problem it cannot recover from. |
| W11 | **P3** | **`/terms`, `/privacy` and `/dpa` are dead links** in the site footer and on the sign-up consent checkbox. A consent checkbox pointing at a 404 is not consent. |
| W12 | **P4** | **Route paths are not type-checked.** The route tree is built from the registry at start-up, so TanStack has no literal paths to type against and `to` narrows to `'/'`. `ui/primitives/Link.tsx` holds the single cast that makes navigation compile; a typo in a path renders NotFound rather than failing the build. |
| W8 | **P4** | **Geist and Geist Mono are not self-hosted.** The stacks fall back to system faces, so nothing breaks, but the intended typography is not what renders. SEC-3.2 forbids a CDN, so the files need to be vendored. |

### Infrastructure and process

| # | P | Issue |
|---|---|---|
| I9 | **P3** | **Rate limiting is single-node.** The `memory` cache driver counts per process, so two API instances each allow the full limit. Correct today (one instance); switch `CACHE_DRIVER` to `redis` before scaling out, or the limit silently doubles per instance. |
| I10 | **P3** | **Idempotency records are never swept.** Rows expire logically after 24 h but nothing deletes them, so the table grows without bound. Needs a scheduled job on the existing queue. |
| I1 | **P2** | **No outbox consumers.** `OutboxRelay.on()` is never called, so every event is written, drained and discarded. Nothing reacts to `VoucherPosted`. The relay works — proven by the event appearing in the same transaction — but the read side, notifications and e-invoicing all depend on handlers that do not exist yet. |
| I2 | **P2** | **No OpenAPI document.** TR-5.2 requires OpenAPI 3.1 generated from the Zod schemas, never hand-written. `@nestjs/swagger` is installed and unused. |
| I10 | **P3** | **Rate limits reset on restart and do not span instances.** The limiter counts through `CachePort`, which is the in-process driver — so a deploy clears every counter, and two API instances would each allow the full limit. Correct for one node, wrong for a fleet. It is the Redis driver's job, and the port is already in place. |
| W23 | **P3** | **Purchase bills cannot be opened.** Invoices now have a document view; bills do not. Same shape, and `GET /purchases/:id` already returns most of what it needs. |
| W24 | **P3** | **No server-rendered PDF.** The invoice prints correctly from the browser, which is how many small businesses produce one — but emailing it to a customer needs the render worker (headless Chromium, network-denied, technical_req §2), which does not exist. |
| W20 | **P3** | **Payments to suppliers have no screen.** The `payment` voucher type, the API and the allocation logic all handle them; only the receipt side has a UI. |
| W21 | **P4** | **The chart of accounts is read-only.** `GET /accounts` exists; nothing creates or re-groups an account. It belongs with Settings, and a half-built editor for the structure every posting depends on would be worse than none. |
| W18 | **P3** | **No GSTR-2B reconciliation.** Purchase bills capture the supplier's bill number precisely so they can be matched against what the supplier filed, and nothing does the matching yet. The input credit is the customer's to lose. |
| W16 | **P3** | **No GST registers or cash-flow statement.** Four financial reports exist; the statutory registers (GSTR-1 and 3B working papers) and a cash-flow statement do not. |
| W22 | **P4** | **AI HSN/SAC lookup is deliberately last.** F19, R5. A suggestion engine over the tax schedule is worth having only once the schedule itself is trustworthy — effective-dated rates are in place, but the seeded HSN set is a starter list, not the full schedule. Import the real schedule before starting this. |
| I9 | **P3** | **The two SQL suites still run against the development database.** The TypeScript tests moved to `vahi_test`; `verify-invariants.sql` and `verify-rls.sql` did not, so they still add fixture rows to `vahi`. They are re-runnable, so this is untidiness rather than a hazard — but it is why the dev database has 81 organizations. |
| I4 | **P3** | **`verify-rls.sql` leaves artefacts.** It creates `rls_fixture` and `rls_results` as permanent tables in `public` and grants on them. Should be `TEMP`, but temp tables do not survive `SET ROLE`, so it needs a different shape — perhaps a dedicated `verification` schema dropped at the end. |
| I5 | **P3** | **No CI configuration.** `npm run gate` exists and passes; nothing runs it automatically. The modularity acceptance tests (MOD-1…MOD-7) are only partly represented — MOD-1 (disable each module in turn) and MOD-7 (adapter swap) have no test at all. |
| I6 | **P3** | **`npm run smoke` is not in `npm run gate`.** It needs a running server, so it cannot simply be appended; it needs a start/wait/stop wrapper. |
| I7 | **P4** | **Health check is shallow.** It queries the database but reports nothing about queue depth, outbox backlog or dead-lettered jobs — the things that actually indicate trouble. |
| I8 | **P4** | **`FilesystemStorageAdapter.signedUrl` points at `/api/v1/documents/download`, which does not exist.** Signed URLs are generated and unusable until the documents module lands. |

### Known environment constraints

| # | Note |
|---|---|
| E1 | **`tsx` cannot run the API.** esbuild does not emit decorator metadata, so NestJS DI fails at boot. Use `nest start` or `nest build` + `node dist/main.js`. Documented in the README; recorded here so nobody "fixes" the dev script back to tsx. |
| E2 | **Dual-package hazard between `@vahi/contracts` (ESM) and the API (CJS).** Already bit us once — `instanceof ZodError` failed across the boundary and turned every validation error into a 500. Fixed structurally in `ProblemFilter`. **Any future `instanceof` against a class from `@vahi/contracts` will fail the same way.** Prefer structural checks, or make the API ESM. |
| E5 | **One hoisted `vite` only.** A second nested copy made `@vitejs/plugin-react`'s types structurally incompatible with the config that used it — the same dual-package hazard as E2, in a different guise. `vite` is declared at the workspace root for this reason; do not add a version to a workspace package. |
| E4 | **Files edited from Windows tooling can land CRLF into `.sh` and `.sql`.** A CRLF shell script fails as "bad interpreter", which reads like an unrelated problem — it cost a debugging pass this session. `.gitattributes` forces LF for `*.sh` on commit; check `file <script>` if a script behaves strangely. |
| E3 | **A new voucher kind needs an `ALTER TYPE … ADD VALUE` migration plus a client regeneration**, because `voucher_kind` is a PostgreSQL enum (TR-6.5). The posting engine still needs no change, which is what TR-3.2.2 actually requires — but "one registration line and nothing else" is not literally true at the persistence layer. Revisit if voucher kinds should become a reference table. |

---

## Fixed

| Session | Issue |
|---|---|
| 2026-08-26 (12) | **You could post an invoice and not open it** (W1 remainder). A document view carrying everything Rule 46 requires on the face of a tax invoice — supplier name, address and GSTIN, HSN per line, place of supply, reverse-charge marker — plus the two views only we see: the ledger entries and what has settled it. The journal sits on the same page because *which accounts did this touch* is the first question asked about any document. |
| 2026-08-26 (12) | **Amount in words** (PRD AC8, Rule 46), in Indian numbering. One lakh is not one hundred thousand — writing the latter on an Indian invoice is wrong, and it is the first thing a customer notices. Worth the care because it is the only figure on the page that cannot be checked by adding a column up, and if the words disagree with the numerals the words are what a court reads. 18 tests. |
| 2026-08-26 (12) | The print stylesheet **omits the ledger entries and the settlement history**. The customer is owed the invoice; our chart of accounts is not their business. Line items are also kept from splitting across a page break, because half a row at the foot of page one is what gets an invoice queried. |
| 2026-08-26 (11) | **The financial statements** (F12). Profit and loss, balance sheet and receivables ageing, all through the registry — adding the last three changed no controller, no route and no page, which is what the registry was for. Grouped by the Schedule III heads the chart of accounts has carried since day one, so the statutory shape falls out of the data rather than a mapping table somebody maintains. |
| 2026-08-26 (11) | The balance sheet **includes the current period result inside equity**, which is the thing most often got wrong. Assets equal liabilities plus equity only once the year is counted — profit is money the business owes its owners — and showing the difference at the bottom as a rounding note would be worse than showing nothing. Verified: 32,400 = 20,400 + 12,000, with the profit figure asserted equal to the one the P&L reports. |
| 2026-08-26 (11) | **Ageing buckets measure from the due date, not the invoice date** (W19). An invoice on 60-day terms raised ninety days ago is thirty days late, not ninety — and a report saying ninety produces an argument with a customer who is right. |
| 2026-08-26 (11) | **Report period controls now follow the report** (W17). A definition declares `as-of`, `range` or `financial-year`; the page offers the matching inputs and the CSV export carries them. The profit and loss account needed a range, and one hard-coded date would have silently reported the wrong period. |
| 2026-08-26 (11) | Balance computation is **shared by all four reports** rather than repeated. Three reports with three slightly different sums is how a business ends up unable to say which figure is the real one. |
| 2026-08-26 (10) | **Receipts, payments and allocation** (F-payments). Until a receipt cleared an invoice, every invoice ever raised was outstanding and the cash position was fiction. Receipts apply oldest-first by default, because applying June before April produces an ageing profile that does not match the cash. |
| 2026-08-26 (10) | The design decision this rests on: **an allocation is not a posting.** A receipt debits the bank and credits the customer whatever it is later applied to; the allocation records only *which* invoices it clears. So moving a receipt between invoices touches no journal line — there is a test asserting the journal rows are byte-identical before and after a re-application. Had allocation been a posting, every correction would be a reversal and a re-post, and a busy month would end with more correction entries than real ones. |
| 2026-08-26 (10) | **Over-allocation is impossible.** Applying more than a document is worth would show it as over-paid and drive receivables negative — a figure that gets noticed in an audit and cannot be explained. Guarded on both sides (the invoice and the receipt) by a database trigger, with a message the user can act on above it. |
| 2026-08-26 (10) | **The posting engine valued every no-tax document at half.** It summed the draft's postings and halved them, which is right for a journal or contra — where the caller supplies both sides — and wrong for a receipt, which supplies only the bank leg and lets the voucher type generate the other. Every receipt was recorded as worth half the money that arrived, and every allocation against it was then refused as over-applied. Found by the first allocation test, not by anything that existed before. |
| 2026-08-26 (9) | **Purchases and input tax credit** (F7). Bills, returns and debit notes. GST on an inward supply is credit you can claim, so it debits the input accounts rather than crediting the output ones — confusing the two would not merely mis-state the balance sheet, it would double the GST liability in the return, and there is a test asserting the output accounts are untouched. |
| 2026-08-26 (9) | **Reverse charge books both legs.** Under RCM the supplier charges nothing: the recipient owes the tax *and* may claim it back. Recording only the credit understates the liability; recording only the liability costs the customer money they were entitled to. Both are written, they net to nothing in cash, and the department reads both. Verified: ₹1,800 appears in the input accounts and ₹1,800 in the output accounts, with the supplier owed the taxable value alone. |
| 2026-08-26 (9) | **The supplier's own bill number is now required** on a purchase. GSTR-2B matches on it, and a bill without one cannot be reconciled against what the supplier filed — so the field that looks like a nicety is the one the input credit depends on. |
| 2026-08-26 (9) | The smoke suite **reported 58 failures when it had really been rate limited.** Registration is the root of every check below it, so one 429 cascaded. It now detects that at the door, explains that the limiter is working as intended, and exits distinctly — a suite that goes red for an environmental reason trains everyone to ignore red. |
| 2026-08-26 (8) | **Nothing computed the trial balance** — the R1 exit criterion (PRD §5.1) and the report every ledger constraint exists to make come out even. Built through a new `ReportRegistry`, so adding the next report is a file and a line. Verified over real postings including rounding: ₹40,644.1842 on both sides, with the round-off account absorbing the difference across three rounded invoices, exactly as it is meant to. |
| 2026-08-26 (8) | The trial balance **reports a difference as an incident, not as a number.** A database that rejects an unbalanced voucher at commit cannot produce an out-of-balance trial balance, so if one appears a constraint has been bypassed — and the report says that, in those words, rather than printing a difference at the bottom for someone to reconcile. |
| 2026-08-26 (7) | **Onboarding validated a GSTIN and then threw it away** (W13). There was no write endpoint at all — the user typed their registration, watched it validate, pressed continue, and it vanished. Worse than never asking: they would have believed it was on file until their first invoice taxed the wrong way. Added `POST /companies/:id/gst-registrations`, which derives the state code from the number rather than asking again, makes the first registration primary, and refuses duplicates. |
| 2026-08-26 (7) | **No item picker** (W15). Every line's description, HSN and rate were retyped on every invoice. Added a proper ARIA combobox — `aria-activedescendant` and arrow keys rather than moving focus — that narrows as you type and still accepts free text, so a one-off supply does not force you to create a master record first. |
| 2026-08-26 (7) | **Tests shared the development database** (I3) — the cause of two false results already. `npm run db:test:setup` now creates `vahi_test`, and the suites prefer it. Verified: a full run left the dev database's 81 organizations untouched and created exactly one in the test database. |
| 2026-08-26 (7) | `setup-test-db.mjs` passed Prisma's `?schema=public` to psql, which rejects it as an invalid URI parameter. Query parameters are now stripped for the admin connection. |
| 2026-08-26 (6) | **Every percentage discount was silently ignored.** `computeLine` tested `line.discountAmount` for truthiness, and callers default it to the *string* `'0'` — which is truthy — so the percentage branch was never reached and the customer was charged full price. A ₹42,298 invoice posted as ₹43,610. Found by walking the whole flow end to end, not by any unit test: every existing test passed either no discount or a percentage with no amount alongside it. Now compares the value rather than the presence, with three regression tests and two smoke checks. |
| 2026-08-26 (6) | **The GST calculator was API-only** (W1's real blocker). A live tax preview would have meant reimplementing GST in the browser — two implementations that drift, showing the user one total and posting another. Moved to `@vahi/contracts`, where both sides run the same function; the tax-engine module re-exports it, so its boundary and the dependency rules are unchanged. |
| 2026-08-26 (6) | **The invoice editor did not exist** (W1) and the "New invoice" buttons were inert. Line grid, customer picker, place-of-supply derivation, live totals and a supply-type explanation. |
| 2026-08-26 (6) | **No onboarding** (W2) — registration landed on an empty dashboard. Two steps, both of which collect something the ledger actually needs. |
| 2026-08-26 (6) | **The party search box was invisible** (W6) — `sr-only`, so it worked for a screen reader and for nobody else. Replaced with a real debounced search input. |
| 2026-08-26 (6) | `Surface`'s escape hatch was named **`style` while taking skin data, not CSS** — misleading to read, and it made `no-raw-design-values` fire on legitimate skin values. Renamed to `override`; the padding it was being used for moved into a new `invoice-new` page skin, which is where it belonged. |
| 2026-08-26 (5) | **There was no public site at all** — the app opened straight onto an auth-gated dashboard. PRD §6.1 specifies eight marketing pages and §6.2 a full authentication set; neither existed. Added the landing, product, pricing and security pages, moved the application under `/app`, and split authentication into sign-in, sign-up, forgot-password and reset-password. |
| 2026-08-26 (5) | **Password reset did not exist** (W2's real cause). No endpoint, no token, no mailer. Added `POST /auth/forgot-password`, `/auth/reset-password` and a token check, reusing `otp_challenges` rather than adding a table. The response is identical for known and unknown addresses — anything else is a free account-enumeration oracle. |
| 2026-08-26 (5) | **Two CSS modules were silently missing** — heredocs that ran before their directory existed. The build caught it; nothing else would have. |
| 2026-08-26 (4) | **`vite` was installed twice** — v5 hoisted at the root by vitest 2, v6 nested in the web app — which made the plugin types incompatible with the config consuming them. Upgraded vitest to 3, declared `vite` once at the root, and dropped the unused `@tanstack/router-plugin`. |
| 2026-08-26 (3) | **A retried invoice POST posted twice** (C2). No idempotency, despite the table and the CORS header existing — so a network timeout on `POST /invoices` left the client unable to retry safely. Now claim-then-execute: the key is inserted as `pending` before the handler runs, so the primary key itself arbitrates the race and two concurrent requests with one key cannot both post. Reusing a key with a *different* body is refused rather than silently returning the first response. |
| 2026-08-26 (3) | **CSRF was half-implemented** (S4). The token cookie was issued and never checked. Now a double-submit guard on cookie-authenticated mutations only — a bearer token is not attached automatically by a browser, so it is not forgeable this way and does not need the check. |
| 2026-08-26 (3) | **No rate limiting** (S5). Per-account lockout does not stop credential stuffing spread across ten thousand accounts, because no single account reaches its threshold. Auth endpoints are now limited per IP; writes and reads per user, with `RateLimit-*` headers so a well-behaved client can back off before being refused. |
| 2026-08-26 (3) | **`InvoiceController.list` cast an unvalidated status filter into Prisma** (C3) — an unknown value came back as a 500 instead of a 422 naming the bad field. |
| 2026-08-26 (3) | **The developer's real Postgres password was in `.env.example` and in two test files**, heading for a public repository. Replaced with placeholders; the tests now require the environment and refuse to guess. |
| 2026-08-26 (3) | **The initial migration's `vahi_app` password is published** and could not be changed retroactively. The application now refuses to boot in production while a connection string still contains one of the published development passwords. |
| 2026-08-26 (2) | **Field-level encryption was never applied** (S1). TOTP secrets, phone numbers and party PANs were stored in plaintext despite `FieldCrypto` existing and passing its own tests — the machinery was there and nothing called it. Replaced with `ProtectedFields`, whose methods are named after the field (`sealTotpSecret`) rather than the operation, so the correct key scope and blind index come along with it. Verified by reading raw columns back, not by testing the cipher. |
| 2026-08-26 (2) | **Blind indexes were never populated** (S2). `pan_bidx` / `phone_bidx` now written on every seal, scoped per tenant so two tenants holding the same PAN produce different indexes. |
| 2026-08-26 (2) | **The audit log chained almost nothing** (S3). Only authorisation denials were recorded; SEC-7.1 wants every mutation. Now an interceptor keyed off the `@RequirePermission` metadata every route already declares, so a new endpoint is audited the moment it exists. Auth events write their own records because they precede a principal. |
| 2026-08-26 (2) | **Party codes were derived from `COUNT(*)`** (C1) — colliding under concurrency and reusing codes after archival, which puts a duplicate code on a printed document. Replaced with `masters.allocate_code`, a row lock inside the caller's transaction, the same mechanism invoice numbering uses. |
| 2026-08-26 (2) | **Enabling MFA logged the user straight out.** `confirmMfaEnrolment` revoked every session for the user, including the one doing the enrolling — so the moment someone turned on their second factor they were signed out, and the natural reaction is to turn it back off. SEC-1.9 says terminate *other* sessions. Found by the new MFA smoke check, not by a unit test. |
| 2026-08-26 (2) | The audit interceptor **double-recorded auth events** — once explicitly, once with a useless generated name (`post:/api/v1/auth/register`). Caught by reading the audit table after a smoke run rather than by a test. It now records only routes that declare a permission. |
| 2026-08-26 | Validation errors returned **500 with the raw Zod issue list in the body** — dual-package hazard made `instanceof ZodError` fail across the ESM/CJS boundary. Now detected structurally. |
| 2026-08-26 | The **breached-password corpus was unreachable**: every entry was shorter than the 12-character minimum, so the check could never fire. Replaced with long-but-trivial patterns; 13 tests, all ≥12 characters. |
| 2026-08-26 | **`verify_audit_chain` reported a false break** when called with a watermark — it started with a null predecessor instead of seeding from the row at `p_from`. Would have raised a false P1 on every incremental nightly run. Migration `0005`. |
| 2026-08-26 | **`no-role-checks` false positive** on `party.role === 'supplier'` (domain data, not authorisation). Rule narrowed to principal-like objects and known role keys; verified against a fixture. |
| 2026-08-26 | **`InvoiceController` was never registered** in `BillingModule`, so every invoice route 404'd. |
| 2026-08-26 | A stale `.tsbuildinfo` made **`nest build` emit nothing while exiting 0**. `incremental: false` in `tsconfig.build.json`. |
| 2026-08-26 | **Provisioning wrote company-scoped rows before a company scope existed** — RLS correctly refused. The provisioner now narrows scope to the row it just inserted, inside the transaction. |
| 2026-08-26 | The RLS suite's cross-tenant write check **passed for the wrong reason** (an ambiguous column reference, not RLS refusing). A false pass in a security gate. |
| 2026-08-26 | The invariant suite was **not re-runnable** — accumulated state broke the audit and tax-rate fixtures on a second run. |
| 2026-08-26 | `number_allocations` had **`UPDATE` revoked too broadly** to record the voucher back-reference. Replaced with a column-level grant on `voucher_id` only. |
| 2026-08-26 | Unique index on the partitioned `vouchers` table was **rejected by PostgreSQL**. Solved with per-partition unique indexes plus a trigger asserting a voucher's date lies inside its own financial year, which makes per-partition uniqueness equivalent to global. |
