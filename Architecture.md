# Vahi — Ledger OS
## System Architecture

| Field | Value |
|---|---|
| Document | Architecture v1.0 |
| Style | Modular monolith, hexagonal modules, event-driven edges |
| Companion docs | [PRD.md](PRD.md) · [technical_req.md](technical_req.md) · [database.md](database.md) |

---

## 1. Drivers

Architecture follows from four forces, in priority order:

1. **Correctness of the ledger.** A double-entry system that can post an unbalanced or duplicated entry is worthless. This drives transactional boundaries, immutability and database-level invariants.
2. **Independent changeability.** The explicit requirement is to change a feature, or restyle one page's containers, without touching anything else. This drives module contracts, registries and the skin engine.
3. **Security at every level.** Multi-tenant financial data with statutory obligations. This drives isolation at four layers, encryption hierarchy and an immutable audit trail.
4. **Unreliable external dependencies.** GST portals fail exactly when they are needed most. This drives ports-and-adapters, queues, sagas and asynchronous compliance artefacts.

**Explicit non-driver:** microservices. A ledger's core invariant — a balanced posting written atomically with its number allocation, stock movement and outbox event — is a single transaction. Splitting that across services buys nothing and costs correctness. Vahi is a **modular monolith with service-grade internal boundaries**, so that extraction later is mechanical rather than archaeological (§14).

---

## 2. Principles

| # | Principle | How it is enforced |
|---|---|---|
| A1 | Modules communicate only through published contracts | `dependency-cruiser` + ESLint boundary rules in CI |
| A2 | The domain layer knows nothing about frameworks or I/O | Lint rule banning framework imports under `domain/` |
| A3 | External systems are ports; adapters are swappable | Every port ships live + sandbox adapters |
| A4 | Writes are transactional; integration is eventual | Transactional outbox, never dual writes |
| A5 | Reads that are not the write model come from read models | Reports never query write tables |
| A6 | The database enforces what the application claims | RLS, deferred constraints, revoked grants |
| A7 | Appearance is data | Tokens → recipes → page skins → tenant branding |
| A8 | Everything financial is append-only | No `UPDATE`/`DELETE` grants on posting tables |

---

## 3. Context (C4 Level 1)

```mermaid
graph TB
    subgraph Users
        OWN["Owner / Controller"]
        ACC["Accountant"]
        OPR["Billing operator"]
        CA["CA / Auditor"]
    end

    VAHI["<b>Vahi — Ledger OS</b><br/>Billing · Books · Compliance"]

    subgraph "Government (India)"
        GSP["GSP → GST portal<br/>GSTR-1 / 3B / 2B"]
        IRP["NIC IRP<br/>e-invoice / IRN"]
        EWB["NIC e-way bill"]
    end

    subgraph "Financial"
        BANK["Banks / Account Aggregator"]
        PAY["Payment gateways"]
    end

    subgraph "Operational"
        MSG["Email · WhatsApp · SMS"]
        AI["AI provider<br/>HSN · OCR · insights"]
        LEGACY["Tally · Busy · Excel"]
        SHOP["E-commerce platforms"]
    end

    OWN --> VAHI
    ACC --> VAHI
    OPR --> VAHI
    CA  --> VAHI

    VAHI <--> GSP
    VAHI --> IRP
    VAHI --> EWB
    VAHI <--> BANK
    VAHI <--> PAY
    VAHI --> MSG
    VAHI --> AI
    LEGACY --> VAHI
    SHOP --> VAHI
```

---

## 4. Containers (C4 Level 2)

```mermaid
graph TB
    subgraph Edge
        CDN["CDN + WAF"]
        ALB["Application Load Balancer"]
    end

    subgraph "Web tier"
        SITE["<b>Marketing site</b><br/>Next.js SSR/SSG"]
        APP["<b>App SPA</b><br/>React + Vite + TanStack"]
    end

    subgraph "Application tier"
        API["<b>API service</b><br/>NestJS modular monolith"]
        WORK["<b>Worker service</b><br/>BullMQ consumers"]
        FLOW["<b>Workflow service</b><br/>Temporal workers"]
        PDF["<b>Render worker</b><br/>Chromium, network-denied"]
    end

    subgraph "Data tier"
        PG[("PostgreSQL 16<br/>primary + replica<br/>RLS enforced")]
        RO[("Read replica<br/>reports")]
        REDIS[("Redis<br/>cache · queues · limits")]
        S3[("Object storage<br/>documents · exports")]
        KMS["KMS<br/>key hierarchy"]
        SEC["Secrets Manager"]
    end

    subgraph "External adapters"
        GSPA["GSP adapter"]
        IRPA["IRP adapter"]
        BNKA["Bank adapter"]
        AIA["AI adapter"]
        MSGA["Messaging adapter"]
    end

    CDN --> SITE
    CDN --> APP
    APP --> ALB --> API
    SITE --> ALB

    API --> PG
    API --> REDIS
    API --> S3
    API --> KMS
    API -.outbox.-> WORK

    WORK --> PG
    WORK --> REDIS
    WORK --> GSPA
    WORK --> IRPA
    WORK --> BNKA
    WORK --> AIA
    WORK --> MSGA
    WORK --> PDF

    FLOW --> API
    FLOW --> WORK

    API --> RO
    PG --> RO
    API --> SEC
```

**Why the split.** The API service is synchronous and latency-bound; the worker service is throughput-bound and talks to systems that fail. Separating them means a GST portal outage cannot exhaust the connection pool that invoice entry depends on. They share one codebase and one deployment pipeline — the difference is which entry point runs.

---

## 5. Backend module map (C4 Level 3)

```mermaid
graph TB
    subgraph "Platform (no domain knowledge)"
        IDN["identity<br/>users, sessions, MFA"]
        TEN["tenancy<br/>orgs, companies, GSTINs, branches"]
        AUTHZ["authorization<br/>roles, policy engine"]
        AUD["audit<br/>hash-chained log"]
        DOC["documents<br/>attachments, storage"]
        NOTIF["notifications"]
        SUB["subscription<br/>plans, entitlements"]
    end

    subgraph "Core accounting"
        LED["<b>ledger</b><br/>accounts, journals, periods, posting engine"]
        MAST["masters<br/>parties, items, HSN, chart of accounts"]
        NUM["numbering<br/>gapless series"]
    end

    subgraph "Transactional"
        BILL["billing<br/>sales vouchers"]
        PUR["purchases<br/>bills, ITC"]
        PAYM["payments<br/>receipts, allocations"]
        INV["inventory<br/>stock, batches, valuation"]
        BANKM["banking<br/>feeds, reconciliation"]
        ASSET["assets<br/>blocks, depreciation"]
    end

    subgraph "Compliance"
        TAX["tax-engine<br/>pure computation"]
        GST["gst-compliance<br/>returns, 2B match"]
        EINV["e-invoicing<br/>IRN, e-way bill"]
    end

    subgraph "Read side"
        REP["reporting<br/>read models, exports"]
        INS["insights<br/>AI generators"]
        PRAC["practice<br/>CA console"]
    end

    subgraph "Integration"
        IMP["migration<br/>Tally, Excel"]
        INTG["integrations<br/>adapter registry"]
    end

    BILL --> LED
    BILL --> TAX
    BILL --> NUM
    BILL --> MAST
    PUR --> LED
    PUR --> TAX
    PUR --> NUM
    PAYM --> LED
    INV --> LED
    BANKM --> LED
    ASSET --> LED
    GST --> LED
    EINV --> INTG
    GST --> INTG
    REP --> LED
    INS --> REP
    PRAC --> REP
    IMP --> LED
    IMP --> MAST

    LED --> AUD
    AUTHZ --> TEN
```

**Dependency rules (enforced in CI)**

1. Platform modules **MUST NOT** depend on domain modules.
2. `ledger` depends only on platform modules. Everything accounting-related depends on `ledger`, never the reverse.
3. `tax-engine` is pure — it depends on nothing and is called by `billing`, `purchases` and `gst-compliance`.
4. Read-side modules (`reporting`, `insights`, `practice`) **MUST NOT** be depended on by write-side modules.
5. Any dependency edge not in the diagram above requires an ADR.

---

## 6. Module anatomy

Every module is a hexagon. `billing` as the worked example:

```mermaid
graph LR
    subgraph "billing module"
        subgraph "api (driving adapters)"
            CTRL["InvoiceController"]
            SCH["Zod schemas"]
        end
        subgraph application
            UC["CreateInvoiceUseCase<br/>AmendInvoiceUseCase<br/>VoidInvoiceUseCase"]
        end
        subgraph domain
            AGG["Invoice aggregate<br/>InvoiceLine VO<br/>Money VO<br/>invariants"]
        end
        subgraph "infrastructure (driven adapters)"
            REPO["InvoiceRepository"]
            LEDA["LedgerPortAdapter"]
            NUMA["NumberingPortAdapter"]
        end
        subgraph contracts
            PORT["BillingPort<br/>InvoicePostedEvent<br/>InvoiceDTO"]
        end
    end

    HTTP[HTTP] --> CTRL --> UC --> AGG
    UC --> REPO --> DB[(PostgreSQL)]
    UC --> LEDA -.-> LEDGER["ledger.contracts"]
    UC --> NUMA -.-> NUMBER["numbering.contracts"]
    UC --> OUTBOX[("outbox")]
    PORT -.published.-> OTHERS["other modules"]
```

**What this buys.** The invoice's business rules — a line must have a positive quantity, an amendment must reference a posted original, place of supply determines the tax split — live in `domain/` with no database, no HTTP, no framework. They run in a unit test in under a millisecond. Replacing NestJS, Drizzle or PostgreSQL replaces `infrastructure/` and `api/` and leaves the rules untouched.

---

## 7. Cross-module communication

### 7.1 Three permitted mechanisms

| Mechanism | Use | Consistency |
|---|---|---|
| **Port call** (sync) | Reads and same-transaction writes within one bounded operation, e.g. `billing` → `ledger.post()` | Strong, same transaction |
| **Domain event** (async, via outbox) | Reactions in other modules, e.g. `InvoicePosted` → e-invoicing, notifications, read models | Eventual |
| **Read model** | Cross-cutting queries, e.g. reporting over ledger + parties | Eventual, bounded ≤ 60 s |

Anything else — a direct table read across ownership, a shared mutable service, a circular import — is a build failure.

### 7.2 Transactional outbox

```mermaid
sequenceDiagram
    participant UC as Use case
    participant DB as PostgreSQL
    participant REL as Outbox relay
    participant Q as Redis stream
    participant H as Handlers

    UC->>DB: BEGIN (SERIALIZABLE)
    UC->>DB: allocate number (row lock)
    UC->>DB: insert invoice + journal lines
    UC->>DB: insert outbox row (InvoicePosted)
    UC->>DB: COMMIT
    Note over DB: One atomic unit.<br/>No dual write, ever.
    REL->>DB: poll unpublished outbox rows
    REL->>Q: publish
    REL->>DB: mark published
    Q->>H: deliver (at-least-once)
    Note over H: Handlers are idempotent,<br/>keyed on event id
```

### 7.3 Event catalogue (core)

| Event | Emitter | Consumers |
|---|---|---|
| `InvoicePosted` | billing | e-invoicing, inventory, reporting, notifications, insights |
| `InvoiceAmended` / `InvoiceVoided` | billing | e-invoicing, reporting, gst-compliance |
| `PurchaseBillPosted` | purchases | gst-compliance, inventory, reporting |
| `PaymentAllocated` | payments | reporting, notifications, insights |
| `IrnGenerated` / `IrnFailed` | e-invoicing | billing, notifications |
| `EwayBillGenerated` / `EwayBillExpiring` | e-invoicing | notifications, reporting |
| `Gstr2bImported` | gst-compliance | purchases (match), notifications |
| `ReturnFiled` | gst-compliance | ledger (period lock), reporting, practice |
| `BankTransactionImported` | banking | reporting, insights |
| `DepreciationPosted` | assets | ledger, reporting |
| `PeriodLocked` / `PeriodUnlocked` | ledger | all write modules |
| `CompanyProvisioned` | tenancy | ledger (seed chart of accounts), numbering, subscription |

**Rules.** Events carry identifiers and a minimal payload, never whole aggregates. Every event is versioned. Handlers are idempotent on `event_id`. A failed handler retries with backoff and lands in a dead-letter queue that is visible in the admin UI — never silently dropped.

---

## 8. Frontend architecture

### 8.1 Shape

```
src/
  app/                     # Shell: providers, router, error boundaries, layout
    registry.ts            # Feature registration — the ONLY place features are wired
  features/                # One folder per feature (§3.3 of technical_req)
    dashboard/ invoices/ purchases/ parties/ banking/ inventory/
    reports/ compliance/ settings/ practice/
  ui/
    primitives/            # Surface, Table, Field, Button, Badge, Money…
    recipes/               # CVA variant definitions per role
    tokens/                # primitives.css, semantic.css, density.css, themes
    skins/                 # Skin engine + resolver
  contracts/               # Types generated from backend contracts (never hand-written)
  lib/                     # Money, date, formatting, i18n, query client
```

### 8.2 Rendering strategy

| Surface | Strategy | Why |
|---|---|---|
| Marketing site | SSG + ISR | SEO and LCP; content changes without deploy |
| Auth + onboarding | SSR shell, client interactivity | Fast first paint, no data leak into HTML |
| Application | SPA, route-level code splitting | Dense, stateful, keyboard-driven; SSR buys nothing here |
| Invoice PDF | Server-rendered HTML → Chromium | One template source for screen and print |

### 8.3 State

| Kind | Owner | Notes |
|---|---|---|
| Server state | TanStack Query | Query keys namespaced by `(company, fy)`; switching context invalidates everything |
| Form state | React Hook Form + Zod | Same schemas as the API — one validation definition |
| UI state | Local `useState` / Zustand slices per feature | Never global unless genuinely shared |
| Session/tenant context | React context, hydrated from token | Read-only to features |
| Theme & density | CSS custom properties on `<html>` | Matches the prototype's `data-theme` approach |

**No global store.** The prototype's `window.VAHI_DATA` global and `Object.assign(window, …)` registration pattern is a prototype convenience. Production uses explicit module imports and typed query hooks — a global mutable object is both a modularity failure and, in a multi-tenant app, a data-leak vector across company switches.

### 8.4 Design system layers

```mermaid
graph LR
    P["1 · Primitive tokens<br/>--graphite-900<br/>--space-3"]
    S["2 · Semantic tokens<br/>--surface --ink-2<br/>--rule --pos --neg"]
    R["3 · Container recipes<br/>card · panel · glance<br/>kpi · insight · table-card"]
    K["4 · Page skins<br/>invoices.skin.ts<br/>dashboard.skin.ts"]
    B["5 · Tenant branding<br/>logo · accent · template"]
    C["<b>&lt;Surface role='…'&gt;</b>"]

    P --> S --> R --> K --> B --> C
```

Each layer overrides the one before. A page skin cannot break another page because its scope is a `data-page` attribute on that route's root.

### 8.5 The skin engine

```tsx
// ui/primitives/Surface.tsx — the only component allowed to emit container styling
export function Surface({ role, children, ...rest }: SurfaceProps) {
  const skin = usePageSkin();               // from route context
  const brand = useTenantBranding();        // from company settings
  const cls = resolveSurface(role, skin, brand);
  return <div className={cls} data-surface={role} {...rest}>{children}</div>;
}
```

```ts
// features/invoices/skin/invoices.skin.ts
// Restyling the Invoices page happens HERE and nowhere else.
export const invoicesSkin: PageSkin = {
  page: 'invoices',
  density: 'dense',
  surfaces: {
    'table-card': { border: 'none',      radius: 'lg', elevation: 2 },
    'glance':     { background: 'surface-2', divider: 'vertical'    },
    'kpi':        { border: 'hairline',  radius: 'sm', padding: 'sm' },
  },
};
```

**Guarantees this gives you**

- Changing one page's container look is a **one-file, data-only** edit.
- A skin cannot leak — resolution is scoped to the page's `data-page` root.
- The `no-raw-design-values` lint rule makes bypassing the system a build failure, so the guarantee does not decay over time.
- Visual regression snapshots per page make an unintended cross-page change immediately visible in review.

### 8.6 Extension points

The app shell reads registries, so a feature adds surfaces without the shell knowing it exists:

```ts
// features/invoices/index.ts
export const register: FeatureRegistration = (r) => {
  r.routes(invoiceRoutes);
  r.nav({ section: 'Billing', id: 'invoices', label: 'Invoices', icon: 'Invoice', kbd: 'G I',
          permission: 'invoice:read' });
  r.widget({ id: 'recent-invoices', size: 'half', permission: 'invoice:read', component: RecentInvoices });
  r.skin(invoicesSkin);
  r.commands(invoiceCommands);   // ⌘K entries
};
```

Deleting one line from `app/registry.ts` removes the feature completely — routes, nav, widget, palette entries and skin.

---

## 9. Key flows

### 9.1 Invoice save → IRN → e-way bill

The single most important flow in the product. Note where the transaction ends.

```mermaid
sequenceDiagram
    actor U as Operator
    participant APP as App
    participant API as API
    participant TAX as tax-engine
    participant NUM as numbering
    participant LED as ledger
    participant OB as outbox
    participant W as Worker
    participant IRP as NIC IRP
    participant EWB as NIC EWB

    U->>APP: fills lines, ⌘↵
    APP->>APP: preview totals (pure fn, ≤16ms)
    APP->>API: POST /invoices  (Idempotency-Key)
    API->>API: authz + entitlement + period-lock check
    API->>TAX: computeTax(...)  [authoritative]
    TAX-->>API: line taxes, totals
    API->>API: reject if client total disagrees

    rect rgb(238,245,255)
    Note over API,OB: ONE SERIALIZABLE TRANSACTION
    API->>NUM: allocate number (row lock, gapless)
    API->>LED: post journal lines (balanced, deferred check)
    API->>OB: InvoicePosted
    end

    API-->>APP: 201 invoice (posted)
    Note over APP: User is done. ~400ms p95.

    OB-->>W: InvoicePosted
    W->>IRP: register IRN (idempotent, retried)
    IRP-->>W: IRN + signed QR + ACK
    W->>API: attach IRN to invoice
    alt e-way bill required
        W->>EWB: generate EWB
        EWB-->>W: EWB no + validity
        W->>API: attach EWB
    end
    alt portal down
        W->>W: backoff → DLQ → visible exception
        Note over W: Ledger already correct.<br/>Compliance artefact retries.
    end
```

**The critical design choice:** the ledger commits before any portal is contacted. A NIC outage on the 20th degrades the product to "invoices post, IRNs pending" instead of "nobody can bill."

### 9.2 GSTR-2B reconciliation

```mermaid
sequenceDiagram
    participant SCH as Scheduler
    participant W as Worker
    participant GSP as GSP
    participant MATCH as Match engine
    participant PUR as purchases
    participant N as notifications

    SCH->>W: monthly (14th) + on demand
    W->>GSP: fetch GSTR-2B for period
    GSP-->>W: portal documents
    W->>W: persist raw (immutable snapshot)
    W->>MATCH: match(books, 2B, tolerance)
    Note over MATCH: key: GSTIN + doc no + date + taxable value
    MATCH-->>PUR: matched / mismatched / not_in_2b / not_in_books
    PUR->>PUR: set ITC status per bill + audit entry
    PUR->>N: exception summary
    Note over PUR: Re-runnable. Produces a diff,<br/>never a silent overwrite.
```

### 9.3 Return filing with maker–checker

```mermaid
stateDiagram-v2
    [*] --> Draft: period opens
    Draft --> Validated: local schema validation passes
    Validated --> Draft: validation errors
    Validated --> PendingApproval: maker submits
    PendingApproval --> Validated: checker rejects (reason)
    PendingApproval --> Submitting: checker approves
    Submitting --> Filed: ARN received
    Submitting --> SubmitFailed: portal error
    SubmitFailed --> Submitting: retry (idempotent)
    Filed --> Locked: period locked, artefacts archived
    Locked --> Revised: revision creates NEW version
    Revised --> Draft
    Locked --> [*]
```

A filed return is never mutated. A revision is a new versioned record; the original stays exactly as filed, with its ARN and JSON.

### 9.4 Migration from Tally

```mermaid
graph LR
    A["Upload<br/>encrypted"] --> B["Parse<br/>sandboxed"]
    B --> C["Map<br/>to Vahi masters"]
    C --> D["Validate<br/>per-row errors"]
    D --> E["Dry run<br/>staging schema"]
    E --> F{"Trial balances<br/>agree?"}
    F -->|no| G["Reconciliation report<br/>BLOCKS commit"]
    G --> C
    F -->|yes| H["Commit<br/>batch id"]
    H --> I["Reversible 30 days"]
```

### 9.5 Authentication and request authorisation

```mermaid
sequenceDiagram
    participant C as Client
    participant WAF
    participant API
    participant POL as Policy engine
    participant DB as PostgreSQL with RLS

    C->>WAF: request plus access token
    WAF->>API: forwarded after rate limits and managed rules
    API->>API: verify token signature, expiry, audience
    API->>API: build principal - user, org, company, branch, roles, entitlements
    API->>POL: may this principal perform this action on this resource?
    alt denied
        POL-->>API: deny
        API->>API: audit the denial
        API-->>C: 403 problem+json, no existence leak
    else allowed
        POL-->>API: allow, plus field-level constraints
        API->>DB: BEGIN, then SET LOCAL app.company_id from the token claim
        Note over DB: RLS re-checks independently.<br/>An app-layer bug still cannot leak rows.
        DB-->>API: rows, tenant-scoped
        API-->>C: 200
    end
```

**The point of the last step:** authorisation is checked twice by two different mechanisms. A logic error in the policy layer still cannot return another tenant's rows, because the database itself refuses.

---

## 10. Integration architecture

```mermaid
graph TB
    subgraph "Application"
        UC["Use case"]
    end
    subgraph "Port (contract, owned by the domain)"
        P["EInvoicePort<br/>generateIrn() cancelIrn()"]
    end
    subgraph "Adapters (interchangeable)"
        A1["NicIrpAdapter (live)"]
        A2["GspIrpAdapter (failover)"]
        A3["SandboxIrpAdapter (dev/test)"]
        A4["RecordedAdapter (CI fixtures)"]
    end
    subgraph "Shared resilience layer"
        RES["Idempotency store<br/>Circuit breaker<br/>Token bucket per GSTIN<br/>Retry + jitter<br/>DLQ<br/>Request/response archive"]
    end

    UC --> P
    P --> A1 & A2 & A3 & A4
    A1 & A2 --> RES
```

- Every adapter implements the same port; selection is configuration, not code.
- The resilience layer is shared, so retry, breaker and rate-limit behaviour cannot drift between integrations.
- Every live request and response is archived with credentials redacted, satisfying both statutory retention and support forensics.
- Sandbox adapters are the default outside production, so no developer or CI run can touch a real portal.

---

## 11. Security architecture

### 11.1 Trust zones

```mermaid
graph TB
    subgraph "Z0 · Internet — untrusted"
        BR["Browser"]
    end
    subgraph "Z1 · Edge — filtered"
        WAF["WAF · TLS · CDN"]
    end
    subgraph "Z2 · Public subnet"
        ALB["Load balancer"]
    end
    subgraph "Z3 · Private app subnet"
        API["API"]
        WK["Workers"]
        PDFW["Render worker<br/>NO egress"]
    end
    subgraph "Z4 · Private data subnet"
        PG[("PostgreSQL<br/>no public endpoint")]
        RDS[("Redis")]
    end
    subgraph "Z5 · Managed, IAM-gated"
        KMS["KMS"]
        SM["Secrets Manager"]
        S3["Object storage"]
    end
    subgraph "Z6 · Third parties"
        EXT["Portals · Banks · AI"]
    end

    BR --> WAF --> ALB --> API
    API --> PG & RDS & S3
    API --> KMS & SM
    WK --> PG & RDS
    WK -->|egress proxy, allow-list| EXT
    API --> PDFW
```

Egress from Z3 to Z6 passes an allow-listed proxy. The render worker has no egress at all, so a malicious invoice template cannot exfiltrate.

### 11.2 Four-layer tenant isolation

Because one leak here ends the company, isolation is not left to one mechanism:

| Layer | Mechanism | What it stops |
|---|---|---|
| 1 · Token | Company scope is a signed token claim; never accepted from a parameter | Parameter tampering |
| 2 · Policy | Central engine evaluates every action against principal scope | Missing controller check |
| 3 · Database | RLS `FORCE`d; app role cannot bypass; scope from `SET LOCAL` | A logic bug in layers 1–2 |
| 4 · Crypto | Per-tenant data keys wrapped by KMS | A raw storage or backup compromise |

A cross-tenant negative test suite runs against every table as a release gate (technical_req SEC-4.4).

### 11.3 Key hierarchy

```mermaid
graph TD
    ROOT["AWS KMS CMK<br/>(per environment)"]
    ROOT --> TDK["Tenant data key<br/>one per company, wrapped"]
    TDK --> F1["Portal credentials"]
    TDK --> F2["Bank credentials & tokens"]
    TDK --> F3["Party bank accounts, PAN"]
    TDK --> F4["Document encryption keys"]
    ROOT --> BYOK["Enterprise BYOK CMK<br/>customer-held"]
    BYOK --> TDK2["Tenant data key (Enterprise)"]
```

Rotation is online: a new key version is created, records are re-wrapped in the background, and the old version is retired once no ciphertext references it. Enterprise BYOK means a customer revoking their key renders their own data unreadable — a deliberate property, documented in the contract.

### 11.4 Audit chain

```
record[n].hash = SHA-256(
    record[n].payload_canonical || record[n-1].hash
)
```

Append-only, no tenant or platform role holds `UPDATE`/`DELETE`, and a nightly verifier walks the chain. A break is a P1 security incident, not a data-quality ticket.

---

## 12. Data architecture

```mermaid
graph LR
    subgraph "Write model (normalised, authoritative)"
        V["vouchers"] --> J["journal_lines"]
        V --> L["voucher_lines"]
        V --> T["line_taxes"]
        V --> SM["stock_movements"]
    end
    subgraph "Read models (derived, rebuildable)"
        TB["mv_trial_balance"]
        AR["mv_receivables_ageing"]
        CF["mv_cashflow_monthly"]
        PL["mv_pl_summary"]
        ST["mv_stock_position"]
        GS["mv_gst_summary"]
    end
    subgraph "Consumers"
        D["Dashboard"]
        R["Reports"]
        I["Insights"]
        P["Practice console"]
    end

    J --> TB & PL & CF & GS
    V --> AR
    SM --> ST
    TB & AR & CF & PL & ST & GS --> D & R & I & P
```

- Read models are **derived and disposable** — any one can be rebuilt from the write model. This is what makes it safe to change a report's shape.
- Refresh is incremental, event-triggered from the outbox, bounded at 60 s staleness, and every screen displays its as-of time.
- Reporting queries run against a read replica so a heavy annual report cannot slow invoice entry.
- Caching is per-tenant-namespaced with event-driven invalidation, never TTL-only guessing, because a stale financial figure is worse than a slow one.

Full schema in [database.md](database.md).

---

## 13. Deployment

```mermaid
graph TB
    subgraph "ap-south-1 Mumbai — primary"
        subgraph "AZ-a"
            A1["API tasks"]
            W1["Worker tasks"]
            D1[("RDS primary")]
        end
        subgraph "AZ-b"
            A2["API tasks"]
            W2["Worker tasks"]
            D2[("RDS standby")]
        end
        R1[("Read replica")]
        S3A[("S3 + versioning + object lock")]
    end
    subgraph "ap-south-2 Hyderabad — DR"
        D3[("Cross-region replica")]
        S3B[("Replicated backups")]
    end

    D1 --- D2
    D1 --> R1
    D1 -.async.-> D3
    S3A -.-> S3B
```

| Environment | Data | Portals | Access |
|---|---|---|---|
| `local` | Seeded synthetic | Sandbox adapters | Developer |
| `ci` | Ephemeral | Recorded fixtures | Automation only |
| `staging` | Anonymised, production-shaped | Portal sandboxes | Team, MFA |
| `production` | Live | Live | Break-glass only |

Deploys are progressive with automated rollback on error-rate or latency regression. Migrations run ahead of code and stay backward-compatible for one release (expand → migrate → contract). A change freeze applies from the 18th to the 20th of each month, the GST filing peak, unless a fix is compliance-critical.

---

## 14. Evolution path

The modular monolith is a decision with a stated exit, not a permanent commitment.

| Trigger | Extract | Why it will be cheap |
|---|---|---|
| Portal calls dominate worker capacity | `e-invoicing` + `gst-compliance` | Already event-driven, already behind ports, owns its tables |
| Reporting load affects transactional latency | `reporting` | Already read-only against a replica, already a separate read model |
| AI cost or latency needs independent scaling | `insights` | Pure consumer of read models; no write path |
| A practice's bulk jobs starve tenants | `practice` | Read-only, separately schedulable |

**What will never be extracted:** `ledger`, `numbering` and the transactional modules that post through them. Their correctness depends on sharing one transaction. Distributing them would trade a compile-time guarantee for a distributed-systems problem, which is a bad trade for a book of accounts.

### Architecture decision record index

| ADR | Decision | Status |
|---|---|---|
| 001 | Modular monolith over microservices | Accepted |
| 002 | PostgreSQL RLS as the tenant isolation backstop | Accepted |
| 003 | Transactional outbox over dual writes | Accepted |
| 004 | Ledger commits before portal calls | Accepted |
| 005 | Tax rules as effective-dated data, not code | Accepted |
| 006 | Token → recipe → skin → branding cascade for visuals | Accepted |
| 007 | Registry-based feature extension | Accepted |
| 008 | Gapless numbering via row lock, not `SEQUENCE` | Accepted |
| 009 | Temporal for long-running compliance and migration sagas | Accepted (R2) |
| 010 | Self-hosted identity rather than a managed IdP | Accepted |
