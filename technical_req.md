# Vahi — Ledger OS
## Technical Requirements

| Field | Value |
|---|---|
| Document | Technical Requirements v1.0 |
| Applies to | All releases R1–R5 |
| Companion docs | [PRD.md](PRD.md) · [Architecture.md](Architecture.md) · [database.md](database.md) |
| Keyword convention | RFC 2119 — **MUST**, **MUST NOT**, **SHOULD**, **MAY** |

Requirement IDs are stable and referenced from tests, ADRs and the traceability matrix (§16).

---

## 1. Scope and conventions

This document states *what the system must do technically and how well*. Structural decisions live in [Architecture.md](Architecture.md); the data model lives in [database.md](database.md).

**Conventions**
- `TR-x.y` — technical requirement.
- `SEC-x.y` — security requirement.
- `NFR-x.y` — non-functional requirement.
- All timestamps are stored UTC, presented in `Asia/Kolkata` unless the user overrides.
- All money in the ledger is `NUMERIC(18,4)` with an explicit currency code. Floating point **MUST NOT** be used for money anywhere, at any layer, including the browser.
- Financial year is 1 April – 31 March. `FY 2025-26` means 2025-04-01 → 2026-03-31.

---

## 2. Technology stack

Chosen for one reason above all: **strict module boundaries that a compiler and CI can enforce**, since the product's first constraint is that features and visuals stay independently changeable.

| Layer | Choice | Why this, not the alternative |
|---|---|---|
| Language | TypeScript 5.x, `strict: true`, everywhere | One language across app, API and shared contracts; the prototype is already React/JSX. Contracts are compile-checked end to end. |
| Frontend | React 19 + Vite + TanStack Router + TanStack Query | Router gives typed, file-based, code-split routes so a feature module owns its routes. Query removes hand-rolled cache invalidation, the usual source of stale financial figures. |
| UI primitives | Radix UI (headless) + CVA recipes + CSS custom properties | Headless keeps behaviour and accessibility separate from appearance, which is what makes the skin axis (TR-3.4) possible. A styled component kit would weld the two together. |
| Styling | CSS custom properties + CSS Modules, tokens generated from a source of truth | The prototype already themes entirely through custom properties. This preserves runtime theming and per-tenant branding without a rebuild. |
| Server | NestJS 11 (modular monolith) on Node 22 | First-class module system with explicit `imports`/`exports` — module boundaries are declared, not conventional, and enforceable in CI. |
| Data access | Drizzle ORM + raw SQL for reporting | Typed schema, migration-first, no lazy-loading surprises. Reporting SQL stays SQL. |
| Database | PostgreSQL 16 | Row-level security, serializable isolation, partitioning, `NUMERIC`, JSONB — everything the ledger and tenant isolation need in one engine. |
| Cache / queue | Redis 7 + BullMQ | Job durability, retries, rate limiting for portal calls. |
| Long workflows | Temporal (from R2) | Filing and migration are multi-day, human-in-the-loop sagas. Cron plus a status column will not survive them. |
| Object storage | S3-compatible, `ap-south-1` | Documents, exports, imports. Server-side encryption with tenant-scoped keys. |
| Search | PostgreSQL FTS (R1–R3) → OpenSearch (R4+) | Do not add an engine before `⌘K` needs it. |
| PDF | Headless Chromium in an isolated, network-denied worker | Invoice templates are HTML — same rendering path as the app; sandboxed because templates carry tenant data. |
| Auth | Self-hosted (Argon2id, TOTP, OIDC client) | Filing credentials and audit obligations make an external identity dependency a compliance liability. |
| Infra | AWS `ap-south-1` (Mumbai) primary, `ap-south-2` (Hyderabad) DR; ECS Fargate; Terraform | Matches the residency claim on the Security page. |
| Observability | OpenTelemetry → Grafana stack | One trace across app, API, DB and portal calls. |

**TR-2.1** Any addition to the runtime dependency set **MUST** be recorded as an ADR with a stated removal path.
**TR-2.2** The application **MUST** build and run against a single `docker compose up` for local development, with no cloud dependency, using sandbox adapters for every external integration.

---

## 3. Modularity requirements

> This section is normative. It exists because the stated requirement is: *change a feature, or change the visuals of the containers on one page, without disturbing anything else.*

### 3.1 Backend module contract

**TR-3.1.1** Every domain capability **MUST** be a self-contained module under `src/modules/<name>/` with exactly this shape:

```
src/modules/billing/
  contracts/          # PUBLIC. Types, DTOs, ports, events. The only importable path.
    index.ts
    billing.port.ts
    billing.events.ts
  domain/             # Entities, value objects, invariants. Zero framework imports.
  application/        # Use cases. Orchestrates domain + ports.
  infrastructure/     # Repositories, adapters, mappers. Implements ports.
  api/                # Controllers, request/response schemas, guards.
  billing.module.ts   # Registration + explicit exports
  README.md           # Purpose, owned tables, events emitted/consumed
```

**TR-3.1.2** A module **MUST NOT** import from another module's `domain/`, `application/`, `infrastructure/` or `api/`. Only `contracts/` is importable. This is enforced by an ESLint boundary rule and by `dependency-cruiser` in CI; a violation fails the build.

**TR-3.1.3** A module **MUST** own its tables exclusively. Cross-module reads go through the owning module's port or through a published read model — never a direct join across an ownership boundary. Ownership is declared in the module `README.md` and asserted by a schema-ownership test.

**TR-3.1.4** Cross-module writes **MUST** be asynchronous, via domain events on the transactional outbox. Synchronous cross-module calls are permitted only for reads and only through a port.

**TR-3.1.5** Every module **MUST** be disableable by configuration. With a module disabled, the system **MUST** boot, its routes **MUST** return `404`, its permissions **MUST NOT** appear in role editors, and no other module may fail.

**TR-3.1.6** The domain layer **MUST** have zero imports from NestJS, Drizzle, HTTP or any I/O library. Verified by a lint rule. This is what keeps business rules testable in milliseconds and portable if the framework changes.

### 3.2 Extension registries

**TR-3.2.1** The following are registries, not switch statements or hard-coded arrays. Adding an entry **MUST** require no edit to any existing file other than the module's own registration:

| Registry | Extends | Contract |
|---|---|---|
| `VoucherTypeRegistry` | New document types | `id`, `numberingSeries`, `validate()`, `toPostings()`, `taxProfile` |
| `ReportRegistry` | Report tabs | `id`, `title`, `query`, `columns`, `exporters`, `permission` |
| `WidgetRegistry` | Dashboard cards | `id`, `size`, `loader`, `component`, `permission` |
| `IntegrationRegistry` | External systems | `id`, `capabilities`, `credentialSchema`, `adapter`, `sandboxAdapter` |
| `TaxRuleRegistry` | Jurisdiction rules | `jurisdiction`, `effectiveFrom`, `effectiveTo`, `resolve()` |
| `ImportRegistry` | Migration sources | `id`, `detect()`, `parse()`, `map()`, `reconcile()` |
| `NotificationRegistry` | Alert types | `id`, `channels`, `template`, `throttle`, `preference` |
| `PermissionRegistry` | Access rights | `id`, `module`, `scope`, `impliedBy` |

**TR-3.2.2** Adding a new voucher type **MUST** require implementing `VoucherType` and one registration line, with **no change** to the posting engine. This is verified by an executable test that adds a synthetic voucher type at runtime and posts it.

**TR-3.2.3** Tax rules **MUST** be effective-dated data, not code. A GST rate change, a threshold change or a new return field **MUST** be deployable as data with no code release.

### 3.3 Frontend module contract

**TR-3.3.1** Frontend code is organised feature-first:

```
src/features/invoices/
  routes/             # Route definitions, code-split
  components/         # Feature-local components
  api/                # Typed client calls + query keys
  model/              # Local state, derivations
  skin/
    invoices.skin.ts  # THE visual contract for this page's containers
  index.ts            # register(): routes, nav, widgets, permissions
```

**TR-3.3.2** A feature **MUST NOT** import from another feature's internals. Shared UI lives in `src/ui/`, shared domain types in `src/contracts/` (generated from backend contracts).

**TR-3.3.3** Feature registration **MUST** be a single `register()` export consumed by the app shell. Removing the import removes the feature entirely — routes, nav entries, widgets, permissions.

### 3.4 The skin axis — changing container visuals per page

This is the mechanism satisfying *"change the visuals of the containers on a particular page."*

**Four layers, each independently editable:**

| Layer | File | Example | Who edits it |
|---|---|---|---|
| 1. Primitive tokens | `ui/tokens/primitives.css` | `--graphite-900: #0a0a0a` | Design system owner, rarely |
| 2. Semantic tokens | `ui/tokens/semantic.css` | `--surface`, `--ink-2`, `--rule` | Design system owner |
| 3. Container recipes | `ui/recipes/surface.ts` | `card`, `panel`, `glance`, `kpi`, `insight` | Design system owner |
| 4. **Page skins** | `features/<page>/skin/<page>.skin.ts` | Overrides for that page only | **Anyone restyling one page** |

**TR-3.4.1** Every visual container **MUST** be rendered through the `<Surface>` primitive with a declared semantic `role`, never with ad-hoc styles:

```tsx
<Surface role="kpi">…</Surface>
<Surface role="table-card">…</Surface>
```

**TR-3.4.2** `<Surface>` **MUST** resolve its appearance in this precedence order, highest first:

```
tenant branding override  →  page skin  →  global recipe  →  semantic token default
```

**TR-3.4.3** A page skin is a plain data object. Restyling the Invoices page **MUST** be achievable by editing `invoices.skin.ts` alone:

```ts
export const invoicesSkin: PageSkin = {
  page: 'invoices',
  surfaces: {
    'table-card': { border: 'none', radius: 'lg', elevation: 2, padding: 'md' },
    'glance':     { background: 'surface-2', divider: 'vertical' },
  },
  density: 'dense',
};
```

**TR-3.4.4** Component files **MUST NOT** contain literal colours, radii, shadows, font sizes or spacing values. A CI lint rule (`no-raw-design-values`) fails the build on any hex code, `rgb()`, `oklch()`, `px` radius, `box-shadow` or numeric `fontSize` outside `ui/tokens/` and `ui/recipes/`.

> The prototype currently violates this heavily — inline `style={{fontSize: 12.5, color: "var(--ink-3)"}}` appears throughout `screens/*.jsx`. **TR-3.4.5** The port from prototype to product **MUST** extract every such literal into tokens and recipes. This is a deliverable of R1, not a later cleanup.

**TR-3.4.6** Changing `density` from `dense` to `comfortable` **MUST** alter row height, cell padding and control heights across the entire app through tokens alone, with no component changes.

**TR-3.4.7** Every page **MUST** have a visual regression snapshot in light and dark at three viewports. A skin change **MUST** show a diff on exactly the intended page and no other.

**TR-3.4.8** Tenant branding (logo, accent colour, invoice template) **MUST** apply at runtime from stored configuration, with no deploy and no rebuild.

### 3.5 Modularity acceptance tests

These are executable and run in CI:

| ID | Test |
|---|---|
| MOD-1 | Disable each module in turn; the app boots, all remaining smoke tests pass |
| MOD-2 | Add a synthetic voucher type at runtime; post it; ledger balances |
| MOD-3 | Add a synthetic report via registry; it appears with correct permission gating |
| MOD-4 | Apply a synthetic page skin; visual diff appears on exactly one page |
| MOD-5 | `dependency-cruiser` reports zero cross-module boundary violations |
| MOD-6 | `no-raw-design-values` reports zero violations |
| MOD-7 | Swap any integration adapter for its sandbox; all integration tests pass |

---

## 4. Functional technical requirements

### 4.1 Ledger and posting engine

- **TR-4.1.1** Every financial document **MUST** produce a balanced set of journal lines. The database **MUST** reject an unbalanced journal via a deferred constraint — application-level checking alone is insufficient.
- **TR-4.1.2** Posting **MUST** run in a single `SERIALIZABLE` transaction covering number allocation, journal write, stock movement and outbox insert.
- **TR-4.1.3** Posted journals are append-only. `UPDATE` and `DELETE` on `journal_lines` **MUST** be revoked from the application database role.
- **TR-4.1.4** A correction **MUST** be a reversal journal or an amendment document linked by `supersedes_id`. The original stays queryable.
- **TR-4.1.5** Document numbers **MUST** be gapless per (company, branch, document type, financial year). Allocation uses a row lock on the sequence, inside the posting transaction — **not** a PostgreSQL `SEQUENCE`, which gaps on rollback.
- **TR-4.1.6** Posting into a locked period **MUST** be rejected at the database level, not only in the API.
- **TR-4.1.7** Trial balance **MUST** be verifiable by a single query returning zero; this query runs as a nightly invariant check and alerts on any non-zero result.

### 4.2 Tax computation

- **TR-4.2.1** Tax is computed by a pure function `computeTax(lines, supplierState, placeOfSupply, rules, effectiveDate)` with no I/O — fully unit-testable and identical on client (preview) and server (authority).
- **TR-4.2.2** The server value is authoritative. A client-computed total that disagrees **MUST** be rejected with a field-level diff, never silently overwritten.
- **TR-4.2.3** Rounding follows Rule 46 with a company-configured policy, applied at document level after line summation, and posted to a round-off account.
- **TR-4.2.4** Intra-state supply splits CGST/SGST; inter-state applies IGST; the determination is derived, and a manual override requires a reason recorded on the document.
- **TR-4.2.5** The tax engine **MUST** support RCM, cess, TDS 194Q, TCS 206C, exports with and without LUT, and nil/exempt/non-GST supplies.
- **TR-4.2.6** A golden-file regression suite of at least 200 real-world invoice shapes **MUST** pass on every commit touching tax code or tax data.

### 4.3 External portal integrations

- **TR-4.3.1** Every external system sits behind a port with at least two adapters: live and sandbox. Sandbox is the default in all non-production environments.
- **TR-4.3.2** All portal calls **MUST** be idempotent, keyed by a client-generated idempotency key stored before the call.
- **TR-4.3.3** Retry uses exponential backoff with jitter, a per-integration circuit breaker, and a dead-letter queue surfaced in the UI as an actionable exception — never a silent failure.
- **TR-4.3.4** A portal failure **MUST NOT** roll back a ledger posting. Compliance artefacts attach asynchronously.
- **TR-4.3.5** Every portal request and response **MUST** be persisted (with credentials redacted) for the statutory retention period.
- **TR-4.3.6** Portal rate limits **MUST** be respected by a token-bucket limiter keyed per GSTIN, not per instance.

### 4.4 Reporting

- **TR-4.4.1** Reports read from read models (materialised views or projection tables), never from write-model tables directly.
- **TR-4.4.2** Read model staleness **MUST** be bounded at 60 s and displayed as an as-of timestamp on every report.
- **TR-4.4.3** Every report **MUST** expose a drill-through returning the exact postings behind a figure.
- **TR-4.4.4** Exports (PDF/XLSX/CSV) **MUST** be generated from the same query as the screen — never a second implementation.

### 4.5 Import and migration

- **TR-4.5.1** Imports run as staged jobs: `upload → parse → map → validate → dry-run → reconcile → commit`. Nothing touches live books before `commit`.
- **TR-4.5.2** Dry-run **MUST** produce a two-sided trial-balance reconciliation. A non-zero difference blocks commit unless explicitly overridden with a reason by an Owner.
- **TR-4.5.3** Every imported record carries a `import_batch_id`. One rollback removes exactly that batch, and is refused if any dependent entry was created afterwards.
- **TR-4.5.4** Uploaded source files are encrypted at rest, access-logged, and deleted on confirmation or after 30 days.

---

## 5. API requirements

- **TR-5.1** REST over HTTPS, JSON. Versioned by path (`/api/v1/`). Breaking changes require a new version and 12 months of overlap.
- **TR-5.2** Every request and response body is validated against a Zod schema; OpenAPI 3.1 is generated from those schemas, never written by hand.
- **TR-5.3** All mutating endpoints accept `Idempotency-Key`. Replays within 24 h return the original response.
- **TR-5.4** List endpoints use keyset (cursor) pagination. `OFFSET` pagination **MUST NOT** be used on tenant data.
- **TR-5.5** Errors follow RFC 9457 `application/problem+json` with a stable `type` URI, and **MUST NOT** leak internal identifiers, SQL, stack traces or the existence of other tenants' records.
- **TR-5.6** Every response carries a `traceparent` correlating to logs and traces.
- **TR-5.7** Rate limits are per (tenant, user, endpoint class), returned via `RateLimit-*` headers.
- **TR-5.8** Public API keys are scoped, expiring, rotatable, and independently rate-limited; key secrets are stored only as hashes.
- **TR-5.9** Webhooks are signed (HMAC-SHA256 over body + timestamp), delivered at-least-once with exponential retry, and consumers can replay from a delivery log.
- **TR-5.10** Every endpoint declares its required permission in code; an endpoint without a declared permission fails a CI check.

---

## 6. Data requirements

- **TR-6.1** Money: `NUMERIC(18,4)`. Quantities: `NUMERIC(18,4)`. Rates: `NUMERIC(9,4)`. Percentages: `NUMERIC(7,4)`.
- **TR-6.2** Every tenant-owned table carries `company_id` and is protected by row-level security (§7.4).
- **TR-6.3** Every row carries `created_at`, `created_by`, `updated_at`, `updated_by`. Financial tables additionally carry `posted_at` and `posted_by`.
- **TR-6.4** Soft deletes are **prohibited** on financial tables. Master data uses `archived_at` and is never physically deleted while referenced.
- **TR-6.5** Enumerations that a customer can extend live in reference tables; fixed technical enums are PostgreSQL enums.
- **TR-6.6** All schema changes ship as forward-only, reversible migrations reviewed by a database owner. Migrations that lock a table beyond 2 s in production are rejected.
- **TR-6.7** Indian number formatting (lakh/crore) is a **presentation** concern only. Stored values and API payloads are unformatted decimal strings.

Full model in [database.md](database.md).

---

## 7. Security requirements

> Defence in depth, stated layer by layer. Each `SEC-` requirement is testable and maps to an ISO 27001:2022 Annex A control and to the SOC 2 criteria.

### 7.1 L1 — Identity

- **SEC-1.1** Passwords hashed with Argon2id (m=64 MiB, t=3, p=4). Bcrypt, PBKDF2 and SHA-family **MUST NOT** be used.
- **SEC-1.2** New and changed passwords checked against a breached-credential corpus; matches rejected.
- **SEC-1.3** TOTP (RFC 6238) second factor, mandatory for Owner and any role with subscription or user-management rights. WebAuthn/passkeys **SHOULD** ship by R4.
- **SEC-1.4** Backup codes are single-use, hashed at rest, and shown exactly once.
- **SEC-1.5** OTP: 6 digits from a CSPRNG, 10-minute TTL, max 5 attempts, hashed at rest, rate-limited per number, per IP and per account.
- **SEC-1.6** Progressive throttling and lockout on failed authentication, with alerting on credential-stuffing patterns.
- **SEC-1.7** Access tokens ≤ 15 min. Refresh tokens rotate on use, are bound to a device fingerprint, and reuse of a rotated token revokes the entire family and raises a security event.
- **SEC-1.8** Session cookies: `HttpOnly`, `Secure`, `SameSite=Lax`, host-prefixed (`__Host-`).
- **SEC-1.9** Password change, email change, 2FA change and role change each terminate other sessions and notify the user out of band.
- **SEC-1.10** "Trust this device for 30 days" binds to a signed device token; the device list is user-visible and individually revocable.

### 7.2 L2 — Authorisation

- **SEC-2.1** Every request resolves a principal with an explicit scope: `{ user, org, company, branch[], roles[], entitlements[] }`.
- **SEC-2.2** Authorisation is evaluated by a central policy engine (CASL-style ability, composed from the `PermissionRegistry`). Ad-hoc `if (user.role === …)` checks are **prohibited** and fail lint.
- **SEC-2.3** Permissions are scoped to company, optionally branch, optionally voucher type, and carry an action verb (`read`, `create`, `post`, `amend`, `approve`, `export`, `file`).
- **SEC-2.4** The Auditor role is read-only enforced at **three** layers: policy engine, a distinct read-only database role, and revoked write grants.
- **SEC-2.5** Maker–checker: documents above a company-configured value require approval by a different user before posting. Self-approval **MUST** be impossible.
- **SEC-2.6** Every authorisation denial is logged with principal, resource, action and reason.
- **SEC-2.7** Entitlement checks (plan limits) run server-side at point of use.
- **SEC-2.8** Practice access requires an active, client-granted authorisation record; revocation invalidates in-flight sessions within 60 s.

### 7.3 L3 — Transport and browser

- **SEC-3.1** TLS 1.3 only (1.2 permitted for legacy portal callbacks); HSTS with `preload`; modern cipher suites only.
- **SEC-3.2** Content-Security-Policy with `default-src 'self'`, nonce-based scripts, no `unsafe-inline`, no `unsafe-eval`.

  > The prototype loads React and Babel from a CDN and compiles JSX in the browser. This is a prototype-only pattern. **SEC-3.2.1** Production **MUST NOT** ship `@babel/standalone`, in-browser compilation, or any CDN-hosted script. All assets are self-hosted, hashed and immutable.
- **SEC-3.3** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and a restrictive `Permissions-Policy`.
- **SEC-3.4** CORS allow-list is explicit; wildcard origins **MUST NOT** be used on authenticated endpoints.
- **SEC-3.5** CSRF: double-submit token on cookie-authenticated mutations, plus `SameSite`.
- **SEC-3.6** Subresource Integrity on any third-party asset that survives review.
- **SEC-3.7** No secret, token or key is ever placed in `localStorage`, `sessionStorage` or a URL.

### 7.4 L4 — Tenant isolation

- **SEC-4.1** PostgreSQL row-level security is enabled and `FORCE`d on every tenant table. The application connects as a non-superuser, non-owner role that cannot bypass RLS.
- **SEC-4.2** Tenant scope is set per transaction via `SET LOCAL app.company_id`, from the verified token — never from a request parameter, header or body field.
- **SEC-4.3** A connection-pool checkout **MUST** reset session GUCs (`DISCARD ALL` or equivalent) to prevent scope bleed between tenants.
- **SEC-4.4** A negative test suite **MUST** attempt cross-tenant reads and writes on every table and assert zero rows and zero writes. This suite is a release gate.
- **SEC-4.5** Object storage keys are namespaced by tenant, with IAM/bucket policy preventing cross-prefix access. Filenames never carry a guessable sequential identifier.
- **SEC-4.6** Cache keys, queue payloads and search indices are tenant-namespaced.

### 7.5 L5 — Application

- **SEC-5.1** All input validated by schema at the boundary; unknown properties stripped, not ignored.
- **SEC-5.2** All database access parameterised. String-concatenated SQL **MUST NOT** exist; enforced by lint and code review.
- **SEC-5.3** Output encoded at render. `dangerouslySetInnerHTML` is banned except for a reviewed, sanitised invoice-template renderer.
- **SEC-5.4** File uploads: extension and magic-byte validation, size caps, antivirus scan, stored outside the web root, served only via signed expiring URLs, never executed.
- **SEC-5.5** SSRF protection on every outbound URL a tenant can influence (webhooks, logo fetch, callbacks): allow-list schemes, deny private and link-local ranges, deny redirects to them, resolve-then-connect to defeat DNS rebinding.
- **SEC-5.6** PDF and OCR workers run in an isolated, network-denied sandbox with a CPU and memory cap.
- **SEC-5.7** Deserialisation of untrusted input into executable structures is prohibited; imports are parsed into validated DTOs.
- **SEC-5.8** Zip and archive handling guards against path traversal, zip bombs and symlinks.
- **SEC-5.9** Errors returned to clients are generic; detail goes to logs with a correlation ID.
- **SEC-5.10** Business-logic abuse limits: per-tenant caps on document creation rate, export volume, invite rate and portal-call rate, with alerting on anomalies.

### 7.6 L6 — Data protection

- **SEC-6.1** Encryption at rest: AES-256 on all volumes, backups, snapshots and object storage.
- **SEC-6.2** Envelope encryption with a per-tenant data-encryption key wrapped by a KMS master key. Enterprise **MAY** supply its own KMS key (BYOK).
- **SEC-6.3** Field-level encryption, using tenant keys, is mandatory for: portal credentials, bank credentials and tokens, API secrets, party bank account numbers, PAN, Aadhaar-adjacent identifiers, and OAuth refresh tokens.
- **SEC-6.4** Encrypted fields are searchable only via blind indexes (HMAC), never by decrypting a column in a scan.
- **SEC-6.5** Keys rotate at least quarterly; rotation is online and re-wraps without downtime.
- **SEC-6.6** Secrets live in AWS Secrets Manager. No secret in source, image, environment file or CI log. Repository scanning blocks commits containing secrets.
- **SEC-6.7** Sensitive values are masked by default in the UI (bank accounts, GSTIN of a party's bank, PAN); unmasking is an explicit, logged action.
- **SEC-6.8** Logs, traces and metrics **MUST NOT** contain PII, credentials or financial figures. A redaction layer runs before export, and a CI test asserts redaction on a corpus of realistic payloads.
- **SEC-6.9** Non-production environments **MUST NOT** hold production data. Refreshes are anonymised and referentially consistent.

### 7.7 L7 — Audit and non-repudiation

- **SEC-7.1** Every create, update, delete, export, login, permission change, unlock and portal submission writes an audit record: actor, role, tenant, entity, action, before, after, timestamp, IP, user agent, request ID.
- **SEC-7.2** The audit log is append-only and **hash-chained** — each record includes the hash of its predecessor, so deletion or alteration is detectable.
- **SEC-7.3** No tenant role, including Owner, may edit or delete audit records. Platform staff cannot either; the database grant does not exist.
- **SEC-7.4** Audit records are retained ≥ 8 years and are exportable by the customer.
- **SEC-7.5** Chain integrity is verified nightly; a break raises a P1 security incident.
- **SEC-7.6** Data exports are themselves audited: who, what scope, when, how many rows, delivered where.

### 7.8 L8 — Infrastructure and supply chain

- **SEC-8.1** Private subnets for all compute and data. The database has no public endpoint. Administrative access via SSM session only — no bastion with a static key, no inbound SSH.
- **SEC-8.2** WAF in front of all public endpoints with managed rule sets plus rate-based rules.
- **SEC-8.3** Least-privilege IAM per service; no wildcard resource policies; access keys replaced by task roles.
- **SEC-8.4** Immutable, minimal, non-root container images; read-only root filesystem; no shell in production images.
- **SEC-8.5** SBOM generated per build; images signed (Sigstore) and verified at deploy.
- **SEC-8.6** Dependencies pinned with a lockfile; automated vulnerability scanning; **critical vulnerabilities patched within 7 days, high within 30**.
- **SEC-8.7** CI/CD requires signed commits, two-person review on `main`, and no interactive production access from developer machines.
- **SEC-8.8** Infrastructure is Terraform-defined; drift detection runs daily; manual console changes are reverted and alerted.
- **SEC-8.9** Annual third-party penetration test and quarterly authenticated vulnerability scanning; findings tracked to closure with an SLA.

### 7.9 L9 — Operational security

- **SEC-9.1** Platform staff have **no** standing access to tenant data. Support access is break-glass: time-boxed, reason-recorded, approved by a second person, visible in the customer's own audit log.
- **SEC-9.2** All platform administrative access requires phishing-resistant MFA.
- **SEC-9.3** Documented incident response with severity classes, on-call rotation, and a **72-hour breach notification** path per DPDP Act obligations.
- **SEC-9.4** Backups are encrypted, tested by quarterly restore drills, and stored in a separate account with object-lock protection against ransomware.
- **SEC-9.5** Security event monitoring with alerting on: RLS denial spikes, authorisation-denial spikes, audit-chain breaks, unusual export volume, unusual portal-call volume, new-region logins.

---

## 8. Privacy and compliance

- **TR-8.1** All personal and financial data is stored and processed within Indian regions. No cross-border replication, including backups and log aggregation.
- **TR-8.2** DPDP Act 2023: consent records, purpose limitation, a data-principal rights workflow (access, correction, erasure where statute permits), and a published grievance officer.
- **TR-8.3** Statutory retention overrides erasure for financial records; an erasure request produces a documented, lawful partial response.
- **TR-8.4** Sub-processors are published with function and region, with 30 days' notice before change.
- **TR-8.5** Data processing agreements are available and machine-generated per customer.
- **TR-8.6** Controls map to ISO 27001:2022 Annex A and SOC 2 Trust Services Criteria, with evidence collected continuously rather than at audit time.

---

## 9. Performance and scale

| ID | Metric | Budget |
|---|---|---|
| NFR-9.1 | Invoice save (post + number + journal), p95 | ≤ 400 ms |
| NFR-9.2 | Invoice save, p99 | ≤ 900 ms |
| NFR-9.3 | List screen first byte, p95 | ≤ 250 ms |
| NFR-9.4 | List screen interactive at 50k rows, p95 | ≤ 700 ms (virtualised) |
| NFR-9.5 | Line-total recalculation on keystroke | ≤ 16 ms |
| NFR-9.6 | Report over a full FY, 100k vouchers, p95 | ≤ 2.5 s |
| NFR-9.7 | Dashboard full load, p95 | ≤ 1.2 s |
| NFR-9.8 | Command palette results | ≤ 150 ms |
| NFR-9.9 | Marketing page LCP, 4G Mumbai | ≤ 1.8 s |
| NFR-9.10 | App initial JS bundle, gzipped | ≤ 200 KB; per-route chunk ≤ 100 KB |
| NFR-9.11 | Bulk 2B match, 10k documents | ≤ 5 min |
| NFR-9.12 | Tally import, 50k vouchers | ≤ 20 min |

**Scale targets (24 months):** 25,000 companies · 500 million journal lines · 5,000 concurrent users · peak 200 invoice posts/second on the 20th of the month.

- **NFR-9.13** All list and report queries **MUST** be keyset-paginated and index-backed. A query plan review is required for any query touching a partitioned table.
- **NFR-9.14** Load tests representing the 20th-of-month filing peak run before every release.

---

## 10. Availability and continuity

- **NFR-10.1** 99.9% monthly availability for standard plans; 99.99% contractual for Enterprise.
- **NFR-10.2** RPO ≤ 5 minutes via continuous WAL archiving; RTO ≤ 4 hours.
- **NFR-10.3** Point-in-time restore for 35 days; quarterly documented restore drill.
- **NFR-10.4** Multi-AZ database with automated failover; stateless services across ≥ 2 AZs.
- **NFR-10.5** Cross-region DR to `ap-south-2` with documented, rehearsed failover.
- **NFR-10.6** Zero-downtime deploys; migrations are backward-compatible for one release (expand → migrate → contract).
- **NFR-10.7** Graceful degradation: if a portal, the search engine or the AI provider is down, core voucher entry continues, with the degradation visible in the UI.
- **NFR-10.8** Filing-window (18th–20th) change freeze unless a fix is compliance-critical.

---

## 11. Observability

- **NFR-11.1** OpenTelemetry traces spanning browser → API → database → portal, correlated by request ID.
- **NFR-11.2** Structured JSON logs with tenant, user, request and trace identifiers — after PII redaction (SEC-6.8).
- **NFR-11.3** RED metrics per endpoint and USE metrics per resource; per-tenant metrics for support triage.
- **NFR-11.4** Business-level alerts, not just technical ones: filing failure rate, IRN failure rate, unbalanced-journal detection, reconciliation backlog, read-model staleness.
- **NFR-11.5** Every alert links to a runbook.
- **NFR-11.6** Nightly data-integrity jobs: trial balance = 0, stock ledger = stock balance, audit-chain intact, no orphan postings, no numbering gaps.

---

## 12. Accessibility, localisation, compatibility

- **NFR-12.1** WCAG 2.2 AA. Contrast ≥ 4.5:1 for text in both themes; the prototype's `--ink-3` on `--surface-2` combinations **MUST** be re-derived to pass.
- **NFR-12.2** Every interaction reachable by keyboard; visible focus; logical tab order; no keyboard traps.
- **NFR-12.3** Semantic tables with proper headers and scope; data tables announce row and column context.
- **NFR-12.4** Screen-reader labels on every icon-only control — the prototype has several unlabelled ones.
- **NFR-12.5** `prefers-reduced-motion` honoured.
- **NFR-12.6** i18n from day one: no concatenated strings, ICU message format, locale-aware dates and numbers. en-IN at launch; Hindi, Marathi, Gujarati, Tamil for operator screens by R4.
- **NFR-12.7** Browsers: last two versions of Chrome, Edge, Firefox and Safari. Minimum 1280×800 for the app; the marketing site and invoice views are responsive to 360 px.
- **NFR-12.8** Print stylesheets for invoices, statements and reports produce exact, paginated output.

---

## 13. Testing and quality gates

| Level | Requirement |
|---|---|
| Unit | Domain layer ≥ 90% branch coverage. Tax engine and posting engine ≥ 95%. |
| Contract | Every module port has consumer-driven contract tests; every external adapter has a recorded-fixture test. |
| Integration | Every API endpoint tested against a real PostgreSQL with RLS enabled as a non-superuser. |
| Security | Automated: SAST, dependency scan, secret scan, container scan. Manual: the SEC-4.4 cross-tenant suite, and an authorisation matrix test asserting every role × endpoint outcome. |
| E2E | Critical journeys — signup → onboarding → first invoice → IRN → filing — in CI on every merge to `main`. |
| Visual | Per-page snapshots, light and dark, three viewports (TR-3.4.7). |
| Performance | Load test against §9 budgets before every release. |
| Accessibility | axe-core in CI plus a manual screen-reader pass per release. |
| Data | Migration tests forward and backward; a golden dataset asserting report figures to the rupee. |

**TR-13.1** A build failing any gate **MUST NOT** be deployable. There is no override path for the security and data gates.

---

## 14. Environments and release

- **TR-14.1** Environments: `local` (compose, all sandbox adapters) → `ci` → `staging` (production-shaped, anonymised data, sandbox portals) → `production`.
- **TR-14.2** Trunk-based development, short-lived branches, feature flags for incomplete work.
- **TR-14.3** Feature flags are typed, defaulted off, evaluated server-side, and removed within two releases of full rollout.
- **TR-14.4** Every release is reproducible from a tagged commit with a signed artefact and an SBOM.
- **TR-14.5** Progressive rollout with automated rollback triggered by error-rate or latency regression.
- **TR-14.6** Database migrations deploy separately from and ahead of application code.

---

## 15. Integration requirements

| Integration | Requirements |
|---|---|
| **GSP (GST filing)** | Two contracted providers with automatic failover; per-GSTIN credentials encrypted; token lifecycle managed; every request/response archived; sandbox adapter for all non-production use |
| **NIC IRP (e-invoice)** | IRN on save above threshold; signed QR stored; 24-hour cancellation window enforced; token auto-refresh; failure never blocks posting |
| **NIC e-way bill** | Generation, Part-B update, extension, cancellation; validity tracking with expiry alerts; distance derived and overridable with reason |
| **Bank feeds** | Account Aggregator (Sahamati) preferred; direct connectors for HDFC, ICICI, Axis, SBI, Kotak; statement import (MT940, CSV, XLSX, PDF-with-review) as universal fallback; credentials never plaintext |
| **Payments** | Razorpay, PayU, Cashfree, UPI collect; webhooks signature-verified; reconciliation to the receipt voucher; PCI scope avoided entirely by never touching card data |
| **Tally migration** | Read `.900`/`.tsf` and Tally XML; masters, opening balances, vouchers, stock; two-sided reconciliation mandatory |
| **E-commerce** | Shopify, Amazon, Flipkart, WooCommerce, Unicommerce — order → invoice with settlement reconciliation |
| **Outbound platform** | REST API, signed webhooks, Zapier, Google Sheets add-on, BI connector, SFTP nightly drop |
| **Messaging** | Transactional email with SPF/DKIM/DMARC; WhatsApp via approved templates with opt-out honoured |
| **AI** | Provider behind a port with a local fallback; tenant data minimised and contractually excluded from training; per-company opt-out; all output advisory |

---

## 16. Traceability

| PRD feature | Primary technical requirements |
|---|---|
| F2 Identity | SEC-1.\*, SEC-2.\*, TR-5.\* |
| F3 Onboarding | TR-4.5.\*, TR-4.3.\*, SEC-6.3 |
| F5 Dashboard | TR-4.4.\*, NFR-9.7 |
| F6 Billing | TR-4.1.\*, TR-4.2.\*, NFR-9.1, NFR-9.5 |
| F7 Purchases / ITC | TR-4.3.\*, TR-4.4.\*, NFR-9.11 |
| F10 Banking | TR-4.3.\*, SEC-6.3, SEC-5.5 |
| F11 GST compliance | TR-4.2.\*, TR-4.3.\*, §15 |
| F12 Reports | TR-4.4.\*, NFR-9.6 |
| F14 Settings / audit | SEC-7.\*, TR-6.3 |
| F15 Practice console | SEC-2.4, SEC-2.8, SEC-7.6 |
| F18 Modularity / theming | TR-3.\* (all), MOD-1…MOD-7 |
| F19 AI | §15 AI row, SEC-5.5, SEC-6.9 |

---

## 17. Constraints and assumptions

**Constraints**
- GSP and NIC APIs define availability during filing peaks; the architecture assumes they will fail and must degrade, not break.
- Statutory formats change with short notice; tax logic is therefore data, not code (TR-3.2.3).
- Data residency forbids several convenient managed services; every third-party service requires a residency review before adoption.

**Assumptions**
- A GSP contract exists before R2 development starts.
- Typical company: 100–2,000 invoices/month, 3–10 users, 1–3 GSTINs. Largest planned: 50,000 invoices/month, 25 users, 10 GSTINs.
- Users are on desktop for entry; mobile is read and approve only until a dedicated mobile release.
