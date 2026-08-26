# Vahi — Ledger OS
## Product Requirements Document

| Field | Value |
|---|---|
| Product | Vahi — Ledger OS |
| Document | PRD v1.0 |
| Status | Baseline for build |
| Owner | Product |
| Source of truth for UI | `Prototype/` — `Vahi.html` (application), `Vahi Site.html` (marketing + auth + onboarding) |
| Companion docs | [technical_req.md](technical_req.md) · [Architecture.md](Architecture.md) · [database.md](database.md) |

---

## 1. Summary

Vahi is a multi-tenant SaaS that runs **billing, purchases, books, inventory and statutory GST compliance for Indian businesses on a single double-entry ledger**, with a free practice console for the Chartered Accountants who audit and file for them.

The wedge is not "another invoicing app". It is the claim the prototype makes in its own headline — *"The ledger your CA signs off on."* Most Indian SMBs run billing in one tool, GST filing in a second and books in a third, then spend the filing window reconciling the three. Vahi makes the invoice, the return and the balance sheet **three views of one set of vouchers**, so they cannot disagree.

Two product surfaces ship together:

1. **Business app** (`Vahi.html`) — dense, keyboard-first, Tally-grade data entry with modern software's speed and reach.
2. **Practice console** — every client company in one list with filing status, 2B gaps, and one-click drill-down to the voucher behind any figure.

---

## 2. Problem statement

| # | Problem | Evidence in prototype | Cost today |
|---|---|---|---|
| P1 | Billing, GST and books live in separate systems | Home: *"billing in one tool, GST in another and books in a third"* | The return never matches the books; adjustments every month |
| P2 | ITC is discovered as lost, not prevented | Purchases screen: 2 unmatched bills, ₹28,346 ITC on hold | Real cash leakage, found after the filing window closes |
| P3 | Compliance artefacts are manual side-quests | E-Way/IRN screen: NIC portal, IRN, EWB validity, expiry | Re-keying into portals; expired e-way bills; rejected filings |
| P4 | Tally has the muscle memory but not the reach | *"the muscle memory of Tally, without the install"* | No multi-user, no remote, no bank feeds, no audit trail |
| P5 | CAs work blind between client data drops | For-CAs page: *"chase data, not clients"* | Email threads; working papers rebuilt every cycle |
| P6 | Migration fear locks businesses in | Onboarding Step 4; Integrations page | Switching cost dominates the buying decision |

---

## 3. Users and personas

| Persona | Prototype anchor | Primary jobs | Success looks like |
|---|---|---|---|
| **Owner / Controller** — "Ravi K., Aarya Trading Co." | Rail footer, Dashboard | Know cash, receivables and tax exposure daily; approve the unusual | Opens Dashboard once a day and needs nothing else |
| **Accountant** — "Priya" | Onboarding Team step | Enter vouchers, reconcile 2B and bank, draft returns | Month-end close needs no rebuild |
| **Billing operator** | Onboarding Team step | Raise invoices fast, collect, dispatch | Invoice entered in ~20 s, IRN + EWB on save |
| **Auditor / CA** — "CA S. Iyer" | For-CAs page, free auditor role | Read everything, query entries, produce working papers | Files 340 clients from one console |
| **Practice partner** | Partner programme | Manage the practice, review before filing | Approval step before any GSP submission |
| **Platform admin (Vahi)** | Settings, Security page | Support without seeing customer data | Break-glass access only, fully audited |

**Anti-persona for v1:** enterprises consolidating foreign subsidiaries; unregistered service firms with no GSTIN.

---

## 4. Product principles

Binding on design and engineering. They exist because the two explicit constraints on this build are **modularity** and **security at every level**.

| # | Principle | Consequence |
|---|---|---|
| PR1 | **Every document posts a voucher.** Nothing exists outside the ledger. | Reporting reads postings, never a parallel "invoices" table. |
| PR2 | **Posted financial records are immutable.** Corrections are reversals or amendments that retain the prior version. | Satisfies Rule 11(g) audit trail; makes disputes resolvable. |
| PR3 | **Density over decoration.** The screen is a ledger page, not a dashboard. | 36 px rows, tabular numerals, mono for identifiers. |
| PR4 | **Keyboard is the primary input device.** | Every voucher type has a shortcut; Tab advances; ⌘↵ saves. |
| PR5 | **Compliance is a report, not a project.** | Returns are derived, never re-keyed. |
| PR6 | **A feature is a module.** Adding, replacing or removing one touches one folder plus one registration line. | §7 F18, technical_req §3. |
| PR7 | **A page's look is data, not markup.** Container visuals resolve through a page skin, so restyling edits a token file, never JSX. | §7 F18, Architecture §8.5. |
| PR8 | **Least privilege, provably.** Every read is tenant-scoped at the database, not only in application code. | RLS + policy engine; technical_req §7. |
| PR9 | **The customer's data is portable on demand.** | Full export in Tally XML / XLSX / JSON. No fee, no ticket, no hold. |
| PR10 | **India-resident by default.** | Primary and replica storage in Indian regions only. |

---

## 5. Scope

### 5.1 Release plan

| Release | Theme | Contents | Exit criterion |
|---|---|---|---|
| **R1 — Books that balance** | Core ledger + billing | Auth, onboarding, company/GSTIN setup, masters (parties, items, chart of accounts), sales invoice, purchase bill, payments/receipts, party ledger, trial balance, P&L, basic dashboard, settings, RBAC, audit trail | A CA can audit a month of entries and the trial balance ties |
| **R2 — Compliance closes itself** | Statutory | E-invoice IRN, e-way bill, GSTR-1, GSTR-3B, GSTR-2A/2B download + reconciliation, return calendar, GSP filing, document store | A real 3B filed from Vahi needing zero manual adjustment |
| **R3 — Money moves** | Banking + inventory | Bank feeds / statement import, rule-based reconciliation, receivables ageing + reminders, inventory with batch and godown, stock valuation, purchase suggestions | Dashboard cash position is trustworthy with no manual entry |
| **R4 — Practice + scale** | CA console, assets, API | Practice console, query register, working-paper pack, fixed assets + depreciation, Schedule III financials, REST API + webhooks, multi-branch, approvals, locked periods | A 340-client practice runs a filing cycle end to end |
| **R5 — Assistance + reach** | AI, integrations, global | AI HSN lookup, insight cards, OCR bill capture, e-commerce connectors, Global market mode, SSO, white-label | Insight cards drive a measurable collection improvement |

### 5.2 Out of scope for v1

Payroll and PF/ESI · TDS return *filing* (computation and 26Q data prep only) · MCA/ROC filing · manufacturing BOM and job work · POS hardware and offline retail billing · multi-currency *books* (Global mode is presentation-only through R5) · lending or working-capital products.

---

## 6. Surface map

Taken directly from the prototype's route tables — `site/shell.jsx` `SITE_ROUTES` and `app.jsx` `SCREEN_META`.

### 6.1 Public site

| Route | Screen | Purpose |
|---|---|---|
| `home` | Landing | Positioning, hero product shot, proof band, testimonials |
| `product` | Product deep-dive | Tabbed modules: Billing / Purchases / Books / Inventory |
| `gst` | GST compliance | Statutory coverage, return calendar, validation story |
| `integrations` | Integrations | Accounting & migration, banking, payments, government, commerce, platform |
| `pricing` | Pricing | 4 plans, yearly/monthly toggle, comparison matrix, FAQ |
| `cas` | For CAs | Practice console, weekly workflow, partner programme |
| `security` | Security & data | Controls, certifications, document pack, sub-processors |
| `contact` | Book a demo | Slot picker, qualification fields, office directory |

### 6.2 Authentication — bare split-panel layout

`login` (email+password / phone OTP tabs, Google) · `otp` (6-box code, resend timer) · `signup` (name, email, mobile, password with strength meter, GSP consent) · `verify` (email verification interstitial) · `forgot` · `reset` (live rule checklist) · `twofa` (TOTP, 30-day device trust, backup code).

### 6.3 Onboarding wizard — 6 steps

`Business` → `GSTIN` (portal verification) → `Numbering` (prefix, start, reset policy, per-document series) → `Import` (Tally `.900`/`.tsf`, Excel/CSV, Busy/Marg assisted, or blank) → `Team` (role-scoped invites) → `Plan`.

### 6.4 Application

| Group | Route | Screen | Shortcut |
|---|---|---|---|
| Workspace | `dashboard` | Dashboard | `G D` |
| Billing | `invoice-new` | New invoice | `N` |
| Billing | `invoices` | Invoices | `G I` |
| Billing | `purchases` | Purchase bills | `G P` |
| Billing | `eway` | E-Way / IRN | `G E` |
| Books | `clients` | Clients (AR) | `G C` |
| Books | `vendors` | Vendors (AP) | `G V` |
| Books | `party-detail` | Party detail | — |
| Books | `banks` | Bank & cash | `G B` |
| Books | `inventory` | Inventory | `G S` |
| Insights | `reports` | Reports | `G R` |
| Setup | `settings` | Settings | `G ,` |

Global chrome: breadcrumb, command palette (`⌘K`), market toggle (IN·₹ / Global·$), theme toggle, notifications, `New` action.

---

## 7. Feature specifications

Format: **ID · Name** → story, behaviour, acceptance criteria. `MUST` / `SHOULD` per RFC 2119.

---

### F1 · Marketing site

**Story.** As a business owner evaluating software, I need to understand what Vahi replaces and whether my data is safe, without a sales call.

**Behaviour.** Server-rendered, CMS-backed content pages. Product screenshots are real component renders against sample data, not images. Pricing is data-driven from the plan catalogue so the site and the billing engine cannot disagree.

**Acceptance criteria**
- AC1 Every page renders server-side; LCP ≤ 1.8 s on 4G from Mumbai.
- AC2 Plan tiers, feature matrix and entitlements come from one source (`plans`) — changing a plan changes both the site and enforcement.
- AC3 Demo booking writes a lead with the chosen slot and issues a calendar invite; double-booking a slot is impossible.
- AC4 The security document list gates NDA items behind a request flow that logs who requested what.
- AC5 No third-party tracker loads before consent; consent state is auditable.

---

### F2 · Identity and access

**Story.** As a user I sign in safely from any device; as an owner I control exactly what each person can touch.

**Behaviour.**
- Email + password, phone OTP, and Google OIDC. TOTP second factor with 30-day device trust and single-use backup codes.
- Passwords: ≥ 10 characters, one digit, one symbol, checked against a breached-password corpus. Strength meter as in `AuthSignup`.
- Short-lived access tokens with rotating refresh tokens bound to a device fingerprint.
- Roles from the onboarding wizard: **Owner**, **Accountant**, **Billing operator**, **Auditor (read-only)**, plus **Practice partner** and **Practice staff**. Permissions scope to `company`, and optionally `branch` and `voucher type`.
- Auditor seats are free and MUST NOT consume the plan's user limit.

**Acceptance criteria**
- AC1 The password reset link is single-use, expires in 60 minutes, and does not reveal whether an account exists.
- AC2 OTP is 6 digits, valid 10 minutes, max 5 attempts, rate-limited per number and per IP; stored only as a hash.
- AC3 Changing a password terminates all other sessions and sends a security notice.
- AC4 2FA is mandatory for Owner and for any role holding subscription or user-management rights.
- AC5 A Billing operator with a valid session cannot read a purchase bill even by direct API call, and the attempt is logged as a denial.
- AC6 Every role assignment change writes to the immutable audit log with actor, target, before and after.

---

### F3 · Onboarding and migration

**Story.** As a new customer I want my first compliant invoice live in ten minutes, with my history intact.

**Behaviour.** The 6-step wizard is resumable — state persists server-side and "Save and exit" returns to the exact step. GSTIN verification calls the GSP taxpayer API and fills legal name, trade name, address, registration type and status. Numbering configures a per-document-type series with a reset policy (`fy` / `never` / `monthly`) and previews the next three numbers live. Import accepts a Tally company file, Excel/CSV templates, competitor backups (assisted), or blank books.

**Acceptance criteria**
- AC1 Any step is skippable; skipped steps become a dismissible setup checklist inside the app.
- AC2 GSTIN verification failure is non-blocking — manual entry proceeds with a "verify later" flag on the company.
- AC3 Import produces a **reconciliation report** comparing source and Vahi trial balances, stored under Reports → Migration.
- AC4 An import leaving a non-zero trial-balance difference is flagged and MUST NOT be silently accepted.
- AC5 Import is reversible for 30 days: one rollback removes exactly the imported batch and nothing entered since.
- AC6 Uploaded source files are encrypted, access-logged, and deleted on import confirmation or after 30 days, whichever is first.
- AC7 Invitations are role-scoped, expire in 7 days, and are revocable.

---

### F4 · Application shell and navigation

**Story.** As a daily user I move between screens without reaching for the mouse.

**Behaviour.** Persistent dark rail grouped Workspace / Billing / Books / Insights / Setup; sticky topbar with breadcrumb, command palette, market toggle, theme toggle. Company and FY context sit in the rail footer and are switchable for multi-company users.

**Acceptance criteria**
- AC1 All shortcuts in the nav table work globally except inside a text input.
- AC2 `⌘K` searches invoices, parties, items, HSN codes and settings; results are tenant-scoped and permission-filtered **at the query level**, not after fetch.
- AC3 Theme choice persists per user per device; light and dark both meet WCAG 2.2 AA contrast.
- AC4 Switching company or financial year re-scopes every open query and clears cached tenant data.
- AC5 Navigation entries are contributed by feature modules through a registry — a disabled module leaves no dead nav item.

---

### F5 · Dashboard and insights

**Story.** As an owner I want to know in ten seconds whether today is normal.

**Behaviour.** KPI strip (Sales, Purchases, Net profit, Receivable — each with delta and prior period), 12-month cashflow bars, receivables ageing donut with four buckets, recent invoices, top items by revenue, GST snapshot for the open period, and three insight cards.

**Acceptance criteria**
- AC1 Every figure drills to the vouchers behind it.
- AC2 KPIs are computed from postings, not a denormalised cache that can drift; served from a read model refreshed within 60 s of a posting.
- AC3 Ageing buckets are Not due / 1–30 / 31–60 / 60+ and always sum to total receivable.
- AC4 The GST snapshot shows the open period, days to due date, and count of pending documents.
- AC5 Insight cards come from named, versioned generators; each states its data window and can be dismissed or muted per user.
- AC6 An AI insight never asserts a figure it cannot link to source rows.

---

### F6 · Sales billing

**Story.** As a billing operator I raise a compliant tax invoice in about twenty seconds without leaving the keyboard.

**Behaviour.** Header (party, dates, place of supply, reverse charge, reference, salesperson), a line-item grid that grows as you type the last row, a live totals panel, compliance toggles (IRN, e-way bill, delivery to buyer, ledger posting), and a buyer-history panel. Selecting a party surfaces GSTIN, terms and open balance. Place of supply drives the CGST/SGST versus IGST split automatically.

**Voucher types in scope:** tax invoice, bill of supply, export invoice (with and without LUT), credit note, debit note, delivery challan, quotation, proforma, recurring invoice.

**Acceptance criteria**
- AC1 Tab order follows visual order; `⌘↵` saves and sends; `Esc` prompts before discarding a dirty form.
- AC2 Tax split derives from supplier state versus place of supply; a manual override requires a reason and is logged.
- AC3 Totals recompute on every keystroke with no visible lag (≤ 16 ms per recalculation).
- AC4 Saving is idempotent — a duplicate submit with the same idempotency key returns the original invoice, never a second one.
- AC5 The invoice number is allocated **gaplessly** at post time, per branch, per document type, per financial year.
- AC6 A posted invoice cannot be edited. "Edit" creates an amendment; the original stays retrievable.
- AC7 If IRN generation fails, the invoice still posts and enters a retry queue with a visible failure state — the ledger is never blocked by an external portal.
- AC8 Amount-in-words, rounding and cess follow Rule 46; rounding policy is a company setting.
- AC9 A credit-limit breach warns the operator and, where configured, requires approval before posting.

---

### F7 · Purchases and ITC

**Story.** As an accountant I want to know my ITC exposure before the filing window closes, not after.

**Behaviour.** Bill entry in item mode or expense-ledger mode, with landed-cost apportionment and duplicate detection on (GSTIN, bill number, FY). Every bill carries a live GSTR-2B match state. OCR capture extracts header and lines for human confirmation. Auto-match from 2B runs on demand and on schedule.

**Acceptance criteria**
- AC1 Match states are `matched` / `mismatched` / `not_in_2b` / `not_in_books` / `deferred`, with the mismatched field named (value, date, number, GSTIN).
- AC2 Matching tolerance is a company setting (default ₹1 on value, exact on GSTIN).
- AC3 ITC status per bill is `claimable` / `on_hold` / `reversed` with a reason and an audit entry on every transition.
- AC4 Rule 42/43 apportionment for exempt turnover is computed per period and **posted as a journal**, never applied invisibly.
- AC5 OCR output is never posted without confirmation; extracted fields carry per-field confidence.
- AC6 Reconciliation is re-runnable for any past period and produces a diff, not a silent overwrite.

---

### F8 · Parties (clients and vendors)

**Story.** As an owner I want one record per party that tells me the full commercial truth.

**Behaviour.** Two list views over one entity: Clients (receivables, credit limits, ageing) and Vendors (payables, spend YTD, 2B state). Party detail carries Ledger, Invoices, Payments, Documents and Contacts tabs, plus registered GST details, the party's bank account on file, and our default collection account.

**Acceptance criteria**
- AC1 A party may be both customer and supplier; balances net only when the user explicitly runs a set-off, which posts a journal.
- AC2 The ledger shows a running balance with Dr/Cr indication and a closing row that ties to the trial balance.
- AC3 GSTIN is checksum-validated and, on demand, verified live against the portal, with the result cached and dated.
- AC4 Credit limit, terms and ageing drive both the list badges and the reminder engine.
- AC5 Party bank details are encrypted; account numbers are masked in lists and unmasked only by an explicit, logged reveal.
- AC6 The statement PDF for any date range matches the on-screen ledger exactly.

---

### F9 · Inventory

**Story.** As a trader I need stock value that flows into my P&L without a separate reconciliation.

**Behaviour.** SKU masters linked to HSN and UQC; stock on hand, rate, GST rate, 90-day sold, trend. Batch, expiry, serial and godown tracking. Valuation on FIFO or weighted average, applied consistently. Reorder levels and purchase suggestions.

**Acceptance criteria**
- AC1 Every stock movement is a voucher and posts to inventory accounts — stock value in reports equals the ledger balance.
- AC2 Valuation method is per company; changing it requires a period close and a documented revaluation entry.
- AC3 Negative stock is blocked by default; permitting it is a company setting that raises a standing warning.
- AC4 HSN and UQC values are validated against the portal's accepted code list before they can reach a return.
- AC5 Bulk item import is transactional — all rows or none — with a per-row error report.

---

### F10 · Banking and reconciliation

**Story.** As an accountant I want the bank to agree with the books daily, without typing.

**Behaviour.** Connected accounts with balance, today and 7-day movement, sparkline. Movements auto-categorised and matched to invoices, bills, tax challans or expenses. Statement import and feed-based reconciliation with learnable rules. Cash-on-hand is a first-class account.

**Acceptance criteria**
- AC1 Bank credentials and tokens are never stored in plaintext; access goes through an encrypted secret reference with per-tenant keys.
- AC2 Every imported transaction carries a bank-provided unique reference; re-importing a statement creates no duplicates.
- AC3 An automatic match is a *suggestion* until accepted, unless the tenant's confidence rules say otherwise; auto-accepted matches are marked as such.
- AC4 Reconciliation state per account per date is queryable and printable, showing unreconciled items on both sides.
- AC5 A reconciled item cannot be edited without breaking the reconciliation, which requires an explicit unreconcile with a reason.

---

### F11 · GST compliance — returns, IRN, e-way bills

**Story.** As a business I want filing to be a review step, not a data-entry project.

**Behaviour.**
- **E-invoice (IRN):** registered with the IRP on save above the applicable turnover threshold; signed QR and acknowledgement stored on the invoice; cancellation inside the 24-hour window.
- **E-way bill:** generated from the invoice with vehicle, transporter ID and distance; validity tracked with expiry warnings; extension supported; Part-B updates on vehicle change.
- **GSTR-1:** built from vouchers — B2B, B2CL, B2CS, exports, credit/debit notes, HSN summary, document series.
- **GSTR-3B:** auto-drafted with liability, ITC claimed, Rule 42/43 reversals, and a variance note against 2B before commit.
- **GSTR-2A/2B:** downloaded per period, matched, exceptions queued.
- **GSTR-9/9C:** assembled from filed returns.
- Filing runs through a GSP connection behind a maker–checker approval step.

**Acceptance criteria**
- AC1 Pre-submission validation runs portal schema rules locally — GSTIN format, HSN digit length by turnover slab, UQC codes, place-of-supply combinations — and blocks submission on error.
- AC2 ARN, filed JSON and portal acknowledgement are stored against the return period and retrievable for ≥ 8 years.
- AC3 A filed return period is locked; a revision creates a new version and never mutates the filed record.
- AC4 All portal calls are idempotent and retried with backoff; a partial failure never leaves books and portal in disagreement without a visible exception.
- AC5 E-way bill expiry within 24 hours raises a notification and appears on the dashboard.
- AC6 Every portal credential is per-GSTIN, encrypted, and rotatable without downtime.
- AC7 A "notice reply pack" assembles the vouchers, ledgers and returns behind any figure into one PDF.

---

### F12 · Reports

**Story.** As an owner or auditor I want statements that need no explanation.

**Behaviour.** Tabs: P&L statement, GST returns, 13-week cash projection, asset depreciation, ageing analysis. Plus balance sheet, trial balance, day book, party statements, stock summary and Schedule III financials.

**Acceptance criteria**
- AC1 Every report has a comparative prior period and an explicit as-of timestamp.
- AC2 Every line drills to the postings producing it.
- AC3 Reports render from a read model; a full-FY report returns in ≤ 2.5 s at p95 for a 100k-voucher company.
- AC4 Export to PDF, XLSX and CSV preserves exact figures, sign conventions and rounding.
- AC5 Reports respect period locks and mark provisional data distinctly.
- AC6 Currency presentation follows Indian lakh/crore grouping in IN mode and international grouping in Global mode; underlying values are unchanged.

---

### F13 · Fixed assets and depreciation

**Story.** As a controller I want depreciation computed and posted under both applicable acts.

**Behaviour.** Block-of-assets model per Income-tax Act §32 (rate, opening WDV, additions, deductions, depreciation, closing WDV) alongside Companies Act Schedule II useful-life computation. Additional depreciation under §32(1)(iia) suggested where eligible.

**Acceptance criteria**
- AC1 Both computations run side by side; the ledger posts the Companies Act figure and the tax figure feeds the tax computation.
- AC2 The 180-day put-to-use rule is applied automatically from the in-use date.
- AC3 A period's depreciation posting is a single reversible run identified by a run ID.
- AC4 A suggested adjustment (e.g. additional depreciation) is never auto-applied; it needs an explicit, logged accept.

---

### F14 · Settings and administration

**Story.** As an owner I configure the system once and trust it.

**Sections** (from the prototype's settings rail): Company profile · Tax & GSTIN · Invoice numbering · Invoice template · Email & WhatsApp · Integrations · Users & roles · Audit log · Backup & export · Billing plan.

**Acceptance criteria**
- AC1 Every setting change is audited with before/after values and actor.
- AC2 Settings affecting posted data (tax regime, rounding, valuation method) are versioned with an effective date and never retroactively change posted vouchers.
- AC3 The audit log is searchable by actor, entity, action and date range, exportable, and **cannot be edited or deleted by any tenant role**.
- AC4 Backup & export produces a full company export in Tally XML, XLSX and JSON with no fee, ticket or retention hold.
- AC5 Integration credentials are write-only from the UI — replaceable, never readable back.
- AC6 Locked periods block posting; unlocking requires an elevated role and a reason, and writes an audit entry.

---

### F15 · CA practice console

**Story.** As a CA I run a filing cycle for hundreds of clients from one screen.

**Behaviour.** Client list with GSTIN, 3B status, 2B gap count and data-pending flags. Bulk 2B matching across the book. Query register — a question raised against a voucher, answered in place, thread attached to the entry. Working-paper pack export. Practice-branded client billing.

**Acceptance criteria**
- AC1 A practice sees a client only while an active, client-granted authorisation exists; revocation is immediate and terminates in-flight sessions.
- AC2 Auditor access is read-only **by construction** — enforced by policy and by database role, not by hiding UI.
- AC3 Bulk operations are queued jobs with per-client outcomes and a resumable failure list.
- AC4 The working-paper pack contains trial balance, ledger scrutiny, GST reconciliation and fixed-asset schedule, timestamped and hash-stamped.
- AC5 Every practice access to client data is recorded in that client's audit log and is visible to the client.

---

### F16 · Subscription and billing

**Story.** As a customer I understand exactly what I pay for, and I can leave with my data.

**Behaviour.** Four plans (Starter / Growth / Business / Enterprise), yearly and monthly, with entitlements on GSTIN count, user count and feature flags. 14-day trial on Growth features, no card. Add-on GSTINs pro-rated.

**Acceptance criteria**
- AC1 Entitlements are enforced server-side at the point of use, never only in the UI.
- AC2 Exceeding an entitlement produces a clear, actionable block — never silent data loss or a partial write.
- AC3 Trial expiry moves the company to read-only for 90 days, with full export available throughout.
- AC4 Auditor seats never count against user limits.
- AC5 Plan changes take effect at a stated boundary, with a pro-ration statement shown before confirmation.

---

### F17 · Notifications and delivery

**Behaviour.** Invoice delivery by email, WhatsApp and print in one action, with a payment link on the PDF. Alerts for filing due, e-way expiry, credit limit, 2B mismatch and payment received. Per-user and per-company channel preferences.

**Acceptance criteria**
- AC1 Delivery is at-least-once with dedupe; a failure is visible on the document with a retry action.
- AC2 WhatsApp uses approved templates; opt-out is honoured immediately and permanently.
- AC3 Outbound documents are served from signed, expiring URLs — never public object storage.
- AC4 No financial figure appears in an SMS or push notification body.

---

### F18 · Theming, containers and extensibility  *(explicit build constraint)*

**Story.** As the product owner I need to change one page's look, or swap a feature, without a rewrite and without regressing anything else.

**Behaviour.** Three independent axes of change:

1. **Token axis** — global palette, typography, spacing, density. Switching `dense`→`comfortable`, or light→dark, touches only token values.
2. **Skin axis** — every page declares a *page skin*: a data object mapping container roles (`kpi`, `table-card`, `panel`, `glance`, `insight`) to visual recipes. Restyling the Invoices page means editing `skins/invoices.skin.ts`. No JSX changes; no risk to other pages.
3. **Module axis** — features are self-contained modules registering their routes, nav entries, dashboard widgets, report tabs, voucher types and settings sections through registries. Disabling a module removes all its surfaces cleanly.

**Acceptance criteria**
- AC1 Restyling any single page's containers requires **zero** changes to component or business-logic files.
- AC2 No component file may contain a hard-coded colour, radius, shadow or font size — enforced by a CI lint rule.
- AC3 Removing a feature module from the registry leaves no dead route, nav item, widget or permission.
- AC4 A tenant-level branding profile (logo, accent, invoice template) applies without a deploy.
- AC5 Adding a new voucher type requires implementing one interface and one registration, with no edits to the ledger engine.

---

### F19 · AI assistance

**Behaviour.** HSN/SAC lookup from a product description with ranked candidates and confidence; bill OCR; predictive insight cards (late-payment risk, margin drift, depreciation opportunities).

**Acceptance criteria**
- AC1 AI output is always a *suggestion* with a confidence figure and a visible accept step. Nothing posts to the ledger automatically.
- AC2 Suggestions cite their basis — the tariff entry, the source rows, the comparison window.
- AC3 Tenant data sent to a model provider is minimised, contractually non-training, disclosed, and disableable per company.
- AC4 A model outage degrades to manual entry, never to a blocked workflow.
- AC5 Prompt inputs derived from tenant data are treated as untrusted; model output is never executed, only displayed for confirmation.

---

## 8. Non-functional expectations

Summarised here, specified in [technical_req.md](technical_req.md).

| Area | Expectation |
|---|---|
| Availability | 99.9% (Starter–Business); 99.99% contractual (Enterprise) |
| Latency | Invoice save p95 ≤ 400 ms; list screens p95 ≤ 700 ms at 50k rows; reports p95 ≤ 2.5 s |
| Durability | RPO ≤ 5 min, RTO ≤ 4 h, 35-day point-in-time restore, quarterly restore test |
| Security | ISO 27001:2022 and SOC 2 Type II control alignment; annual third-party pen test |
| Privacy | DPDP Act 2023; India-only residency; 72-hour breach notification |
| Retention | Financial records and audit log kept 8 years; export always available |
| Accessibility | WCAG 2.2 AA |
| Localisation | en-IN first; Hindi, Marathi, Gujarati, Tamil for operator-facing screens |

---

## 9. Success metrics

| Metric | Definition | Target (12 months) |
|---|---|---|
| Time to first compliant invoice | Signup → first posted invoice with IRN | ≤ 10 min median |
| Invoice entry time | Median keystroke-to-save, 3-line invoice | ≤ 20 s |
| Filing without adjustment | 3B filings needing zero manual journal | ≥ 85% |
| ITC recovered | ITC flagged pre-filing that would otherwise lapse | ≥ ₹1L per customer per year, median |
| Migration success | Imports with zero trial-balance difference | ≥ 95% |
| Practice adoption | Client companies per active practice | ≥ 25 |
| Retention | Net revenue retention | ≥ 110% |
| Reliability | Portal submissions succeeding on first attempt | ≥ 98% |
| Support load | Tickets per 100 companies per month | ≤ 8 |

---

## 10. Risks and mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | GSP / NIC instability at filing peaks | Missed filings, trust destroyed | Queue with backoff and dead-letter, multi-GSP failover, filings never block the ledger, visible exception UI |
| R2 | Statutory change (rates, formats, thresholds) | Wrong returns | Tax rules as versioned, effective-dated **data**, never code; regression suite of real returns |
| R3 | Migration data loss or mismatch | Customer cannot switch | Two-sided trial-balance reconciliation as an acceptance gate; 30-day reversible import |
| R4 | Tenant data leakage across companies | Existential | Isolation at four layers — token scope, policy engine, RLS, per-tenant encryption keys |
| R5 | Ledger corruption from concurrent posting | Books do not balance | Serializable posting transactions, sequence locking, invariant checks in the database |
| R6 | Modularity erodes into a big ball of mud | Rewrite in year two | Dependency rules enforced in CI; module contracts; ADR gate on cross-module imports |
| R7 | Design drift across pages | Inconsistent product | Token + skin architecture with lint enforcement; per-page visual regression tests |
| R8 | AI suggestion accepted uncritically | Wrong tax posted | Confidence surfaced, mandatory accept step, full audit of accepted suggestions |
| R9 | Practice access misused | Client trust | Client-granted revocable authorisation, read-only database role, visible in client audit log |

---

## 11. Open questions

1. Which GSP partner is primary, and is a second contracted for failover at launch?
2. Does R1 ship multi-branch, or is single-branch acceptable for the first cohort?
3. WhatsApp delivery via a BSP or the direct Cloud API — this changes template approval lead time.
4. Global (non-IN) mode: presentation-only, or genuine multi-currency books with revaluation? This PRD assumes presentation-only through R5.
5. Data escrow for Enterprise — third-party agent, or customer-held keys?
6. Composition scheme (CMP-08) filing path — R2 or deferred to R4?

---

## 12. Glossary

**ARN** filing acknowledgement reference · **EWB** e-way bill · **GSP** GST Suvidha Provider · **GSTIN** GST identification number · **HSN/SAC** goods and services classification codes · **IRN / IRP** invoice reference number and its registration portal · **ITC** input tax credit · **QRMP** quarterly return, monthly payment scheme · **RCM** reverse charge mechanism · **UQC** unit quantity code · **WDV** written-down value.
