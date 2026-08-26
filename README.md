# Vahi — Ledger OS

A modular monolith for Indian GST accounting. This repository is the working
build; the agreed baseline lives in [PRD.md](PRD.md),
[technical_req.md](technical_req.md), [Architecture.md](Architecture.md) and
[database.md](database.md), and the original clickable prototype is in
[Prototype/](Prototype/).

## Running it

Prerequisites: Node 22+, PostgreSQL 17 on `localhost:5432`.

```bash
npm install
cp .env.example .env          # then fill in the three key values, see below
createdb vahi                 # or: psql -U postgres -c 'CREATE DATABASE vahi'
npm run db:migrate -w @vahi/api
npm run db:seed -w @vahi/api  # UQC codes, HSN starter set, system roles
npm run db:test:setup         # a separate vahi_test, so tests never touch your data
npm test

npm run dev -w @vahi/api      # API on http://localhost:3001
npm run dev -w @vahi/web      # App on http://localhost:5173
npm run smoke                 # 89 checks over real HTTP against the API
```

The web dev server proxies `/api` to the API, so the browser sees one origin.
That is not just convenience: it means the session cookie, `SameSite` and the
CSRF double-submit all behave in development exactly as they will in
production, instead of being papered over by permissive CORS.

> The API must be started through `nest start` or a `nest build` + `node dist/main.js`.
> `tsx` will not work: it compiles with esbuild, which does not emit the decorator
> metadata NestJS resolves dependencies from, so every injection fails at boot.

Generate the local secrets `.env` needs:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MASTER_KEY_B64, BLIND_INDEX_KEY_B64
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"      # JWT_SECRET
```

The migration creates the `vahi_app` and `vahi_readonly` roles itself. The
database `vahi` must exist first (`createdb vahi`, or `CREATE DATABASE vahi`).

## Stack, and where it departs from the documents

| Layer | Running | The documents say | Why |
|---|---|---|---|
| ORM | **Prisma 6** | Drizzle | Chosen deliberately. DDL Prisma cannot express is hand-written SQL — see below. |
| Database | **PostgreSQL 17** | PostgreSQL 16 | Superset; `uuidv7()` is polyfilled until PG18. |
| Queue | **PostgreSQL `SKIP LOCKED`** | Redis + BullMQ | No Redis available. Same port, different driver. |
| Cache | **In-process LRU** | Redis | Same. Single-node only, and it says so. |
| Storage | **Local filesystem** | S3 `ap-south-1` | No AWS. Tenant namespacing and signed URLs preserved. |
| Key management | **Local master key** | AWS KMS | No AWS. Envelope encryption is real AES-256-GCM either way. |

Every one of these is a `*_DRIVER` switch in `.env` behind a port in
`apps/api/src/kernel/ports/`. Moving to Redis or S3 changes
`kernel.module.ts` and nothing above it — which is what TR-2.2 asks for.

### Migrations are SQL, not generated

`schema.prisma` is the typed client's view of the database. It is **not** the
authority on DDL, because the things that make this schema trustworthy have no
Prisma representation:

- row-level security policies, `FORCE`d, on every tenant table
- the deferred constraint trigger that rejects an unbalanced voucher
- declarative partitioning of `vouchers` and `journal_lines` by voucher date
- `REVOKE UPDATE, DELETE ON journal_lines` — posted journals are append-only
- the hash-chained audit trigger
- gapless number allocation under a row lock

Those live in `apps/api/prisma/migrations/*/migration.sql`, hand-written and
forward-only. `npm run db:drift -w @vahi/api` fails if the two drift apart.

## What is proven, not just written

Three suites, all of which print a pass/fail table and exit non-zero on failure:

```bash
npm run verify:db     # the two SQL suites, against the live database
npm run smoke         # 89 HTTP checks against a running API
npm run verify:all    # both
```

The SQL suites are re-runnable: they scope their audit-chain checks to the rows
they append and use a fresh fixture each time, so running twice in a row gives
the same answer rather than accumulating state from the last run.

`verify-invariants.sql` (11 checks) attempts, and must fail to do, each of:
post an unbalanced voucher · edit a posted voucher's total · post into a locked
period · date a voucher outside its financial year · reuse an invoice number ·
leave a gap after a failed post · write a journal line with both a debit and a
credit · tamper with the audit chain undetected · overlap two tax-rate periods.

`verify-rls.sql` (9 checks) runs **as `vahi_app`** and must fail to: read
anything without a tenant scope · read another tenant's row by primary key ·
write a row stamped with another tenant's id · update or delete a journal line ·
alter the audit log · retain scope into the next transaction.

The application connects as `vahi_app`, which is `NOSUPERUSER NOBYPASSRLS` and
does not own the schema. `PrismaService` verifies that on every boot and refuses
to start otherwise — a deployment pointed at the owner role fails loudly instead
of quietly serving every tenant through a policy that no longer applies.

## The modularity gates

```bash
npm run gate          # typecheck + lint + boundaries + tests
npm run boundaries    # dependency-cruiser, on its own
```

`.dependency-cruiser.cjs` encodes the module graph from Architecture §5: a
module is reachable only through its `contracts/`, platform modules cannot
depend on domain modules, `tax-engine` depends on nothing, and write-side
modules cannot depend on the read side. An edge that is not in the diagram is a
build failure until an ADR adds it — see
[docs/adr/0001](docs/adr/0001-posting-engine-computes-tax.md) for the one that
exists.

`tools/eslint-plugin-vahi` adds five rules the compiler cannot express:
`module-boundaries`, `pure-domain` (no framework or I/O in `domain/`),
`no-raw-design-values` (TR-3.4.4, the rule that keeps the skin system from
decaying), `no-role-checks` (SEC-2.2), and `no-float-money`.

## Layout

```
packages/contracts/     Types and Zod schemas shared by the API and the browser.
                        Money lives here — one decimal type, no floats anywhere.
apps/api/
  prisma/               schema.prisma + hand-written SQL migrations
  scripts/              the verification suites and the HTTP smoke test
  src/kernel/           config, db, crypto, ports, adapters, outbox, registries
  src/modules/          one folder per capability, contracts/ is the only door
  src/app/              the composition root — orchestration across modules
apps/web/
  src/ui/tokens/        primitives → semantic → density (layers 1 and 2)
  src/ui/recipes/       container recipes per role (layer 3)
  src/ui/skins/         the skin engine and resolver
  src/ui/primitives/    Surface, Table, Field, Button, Badge, Money
  src/features/         one folder per feature; each has a register()
  src/app/              shell, router, session — features.ts is the only wiring
tools/eslint-plugin-vahi/
docs/adr/
```

## The frontend

Four token layers, and a `<Surface role="…">` that is the only component
permitted to emit container styling. Restyling one page is a one-file, data-only
edit — see `features/invoices/skin/invoices.skin.ts`, which makes the invoice
table borderless and lifted while the dashboard stays bordered and calm. Neither
knows the other exists, because a skin is scoped to its route's `data-page`.

`no-raw-design-values` is what keeps that true: not one component file contains
a hex code, a pixel radius or a hard-coded font size, and the build fails if one
appears. Density is four tokens, so `dense` → `comfortable` changes row heights,
cell padding and control heights across the whole app with no component change
(TR-3.4.6).

Features register themselves. `src/app/features.ts` is the only file that names
them; deleting a line removes that feature's routes, navigation entry, dashboard
widget, command-palette entries and skin, and nothing in the shell mentions any
feature by name.

## Known gaps

[issues.md](issues.md) is the running tracker, reviewed at the end of every
session: what is open, what was fixed and when, and — the category worth
watching — controls that are *built but not wired*, where the code exists and
passes its own tests but nothing calls it. That is more dangerous than a missing
control, because it reads as present.

## The API

`GET /api/v1/capabilities` returns what this deployment can do — the registered
voucher types and the full permission catalogue — assembled at boot from
whichever modules are enabled. It is the honest answer to "what does this build
support", because it is generated rather than written down.

| | |
|---|---|
| `POST /auth/register` · `/login` · `/refresh` · `/logout` | Argon2id, TOTP, rotating refresh tokens |
| `GET /auth/context` | The app shell's bootstrap call: user, companies, permissions |
| `POST /auth/mfa/begin` · `/mfa/confirm` · `/password` · `GET /devices` | Second factor and session management |
| `GET/POST /companies` · `GET /companies/:id` · `POST /companies/switch` | Provisioning and company switching |
| `GET/POST /parties` · `GET /parties/:id/statement` | Party master; the statement is a ledger query |
| `GET/POST /invoices` · `GET /invoices/:id` | Keyset-paginated; posts through the ledger port |

Every endpoint declares its required permission. One that declares none is
refused rather than served — TR-5.10 fails closed, so a route nobody classified
cannot be reached by accident.

## Where it stands

Working end to end, exercised over HTTP: registration and sign-in, company
provisioning with a Schedule III chart of accounts, party creation, the
registry-driven posting engine, GST computation (intra/inter-state, inclusive
pricing, cess, round-off), gapless numbering, sales invoices, credit notes,
bills of supply, party statements, the transactional outbox, session rotation,
and tenant isolation.

Not built yet: purchases and ITC, banking and reconciliation, inventory, fixed
assets, GST returns and e-invoicing, reports, the CA practice console, and the
entire web application.
