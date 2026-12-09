# Repository Guidelines

Bun monorepo for **Maranatha**, a small Indonesian online shop: Hono API + MySQL (Drizzle) backend, SvelteKit storefront, **manual bank-transfer payment** (checkout → order `pending` with transfer instructions → admin approve/cancel). UI copy and comments are in Indonesian.

## Development Commands

```bash
bun install                                        # all workspaces, single bun.lock
docker compose up -d mysql                         # dev DB on :3306
docker compose up -d mysql-test                    # test DB on :3308 (required for tests)
docker compose --profile dev up -d minio minio-init # MinIO only if touching uploads

bun run db:migrate && bun run db:seed              # from repo root
bun run dev                                        # api :8787 + web :5173 (Vite proxies /api)
cd apps/api && bun test                            # preferred; see Testing & QA
bun run build                                      # build all workspaces (shared has none)
bun run check --filter web                         # svelte-check — the repo's only typecheck
scripts/smoke.sh http://localhost:5173             # E2E: order → admin approve → paid
```

There is no root lint script and no tsc emit step — Bun executes TS directly; API/shared code is typechecked only by editors/IDE (both extend `tsconfig.base.json`: strict + `noUncheckedIndexedAccess`). Only `apps/web` has a `check` script (`svelte-check`).

## Architecture & Data Flow

```
browser ──/api/*──▶ SvelteKit (Vite dev proxy or hooks.server.ts reverse proxy)
                          │ server-side: API_INTERNAL_URL
                          ▼
                   Hono API (apps/api) ──▶ MySQL (Drizzle)  ──▶ S3/MinIO (presigned POST upload)
```

- **packages/shared** — single file `packages/shared/src/index.ts`: zod schemas + `z.infer` types consumed by both apps. Package name is **`shared`** (not `@maranatha/shared`), exports only `"."`, source `.ts` consumed directly (no build/dist). Add new schemas/types to `src/index.ts`; `import … from "shared/foo"` does not work.
- **apps/api** — Hono app built via pure factory `buildApp({ pool, env, uploads })` in `apps/api/src/app.ts`; tests call `app.request()` in-process (no network). Entry `src/index.ts` wires `createDb` (`src/db/client.ts`) + `envFromProcess()` (`src/env.ts`, throws `env <KEY> is required` at startup on missing vars). Each route module is a function `xxxRoutes(deps): Hono` mounted under `/api` in `app.ts`; each creates its own `drizzle(deps.pool, { schema })`.
- **apps/web** — SvelteKit 3 + Svelte 5 (runes forced), Tailwind v4 via Vite plugin, adapter-bun. **No `svelte.config.js`**: Kit config (adapter, compilerOptions) lives in `apps/web/vite.config.ts` inside `sveltekit({...})`.

### Order lifecycle (authoritative behavior)

`pending → paid` (admin approve) or `pending → cancelled`; any other transition → `409 INVALID_STATE`.

- Create (`POST /api/orders`): validates via `createOrderSchema` (400 `VALIDATION`), checks active products (`400 PRODUCT_UNAVAILABLE`) and stock (`409 OUT_OF_STOCK` with `{items:[{productId, available}]}`), computes subtotal/shipping/total **server-side only**, inserts order + item snapshots with a 3-attempt retry on order-code collision (`ER_DUP_ENTRY`).
- **Stock is decremented only on approve**, not at order creation, inside one transaction with `SELECT … FOR UPDATE` and a guarded `UPDATE products SET stock = stock - qty … AND stock >= qty`. (Root README claims decrement-at-create; that is stale — code and tests decrement on approve.)
- Approve: `POST /api/admin/orders/:id/approve`; cancel restores nothing (stock was never taken); public order view `GET /api/orders/:code` omits email/phone (PII), admin view includes them.

### Auth model

- **Admin**: single password from `ADMIN_PASSWORD`, `timingSafeEqual` check → cookie `admin_session` = HMAC-SHA256 of fixed string with `ADMIN_SESSION_SECRET` (base64url), HttpOnly SameSite=Lax, 8h. `requireAdmin` middleware is mounted in `app.ts` for `/api/admin/*` — but `/api/admin/login|logout|me` are registered **before** the middleware on purpose (see comment in `app.ts`); keep that ordering when adding admin routes.
- **Member**: `POST /api/auth/register|login` → cookie `member_session` = HMAC of `member-{id}`, 30d, password hashing via `Bun.password`. Resolution in `src/lib/member-session.ts` brute-forces ids 1..10000 comparing HMACs — works but O(n); fine for demo scale.
- Errors are always `{ error: "CODE" }` with uppercase codes: `VALIDATION`, `NOT_FOUND`, `UNAUTHORIZED`, `WRONG_PASSWORD`, `WRONG_CREDENTIALS`, `EMAIL_TAKEN`, `PRODUCT_UNAVAILABLE`, `OUT_OF_STOCK`, `INVALID_STATE`, `INVALID_CONTENT_TYPE`.

### Uploads

`src/lib/s3.ts` — presigned POST (not PUT) to S3/MinIO: key `products/<uuid>-<filename>`, whitelist jpeg/png/webp, 5 MB limit, 600s expiry. `S3_ENDPOINT` presence switches `forcePathStyle` (MinIO); `S3_PUBLIC_BASE_URL` is the browser-reachable URL and may differ from the internal endpoint.

## Key Directories

| Path | Purpose |
|---|---|
| `apps/api/src/routes/` | Hono route modules: `products.ts`, `orders.ts`, `member-auth.ts`, `admin-auth.ts`, `admin-orders.ts`, `admin-products.ts` |
| `apps/api/src/db/` | `schema.ts` (Drizzle tables: products, members, orders, order_items), `client.ts`, `migrate.ts`; migrations in `apps/api/drizzle/` |
| `apps/api/src/lib/` | `auth.ts`, `member-session.ts` (cookies/tokens), `s3.ts` (`UploadPresigner` interface + `createS3Presigner`), `order-code.ts` (`ORD-` + 8 chars, no I/O/0/1) |
| `apps/api/tests/` | bun:test integration tests against real MySQL on :3308 |
| `apps/web/src/lib/` | `api.ts` (all fetch wrappers; `admin.*` group), `stores/cart.svelte.ts`, `stores/member.svelte.ts`, `components/ProductCard.svelte` |
| `apps/web/src/routes/` | SvelteKit routes; SSR: `/`, `/products`, `/products/[id]`, `/order/[code]`; client-only: `/cart`, `/checkout`, `/login`, `/register`, `/admin` |
| `packages/shared/` | `src/index.ts` only |
| `scripts/smoke.sh` | curl-based E2E smoke (needs web+api running, seeded DB, `python3`) |
| `docs/superpowers/` | Design spec + implementation plan (Indonesian); canonical for intent |

## Code Conventions & Common Patterns

- **Dependency injection**: route modules take `deps` (`{ pool, env, uploads? }`) — never import process env or the pool directly inside routes. `Env` type in `apps/api/src/env.ts`; a shared `AppDeps` lives in `routes/products.ts`.
- **Validation**: zod schemas from `shared` via `.safeParse` on `c.req.json().catch(() => null)`; failure → `400 VALIDATION`. Client-supplied prices are ignored; totals computed server-side. Money is **integer rupiah**, never floats.
- **Data modeling**: schema fields are camelCase TS over snake_case MySQL columns (e.g. `imageUrl` ↔ `image_url`); enums via `mysqlEnum`; item rows are snapshots (`productName`, `unitPrice` copied). In shared schemas: `*Schema` variables, `PascalCase` types via `z.infer`, `as const` arrays for enums (no TS `enum`), ISO-string dates.
- **Responses**: hand-mapped JSON objects (explicit field lists, dates `.toISOString()`) — no `select *` passthrough. Buyer payloads exclude PII; use `AdminOrder` from shared for admin views (note: `apps/web/src/lib/api.ts` redefines a local `AdminOrder` — prefer shared types when touching it).
- **Transactions**: approve flow uses `db.transaction` + throw-strings (`NOT_FOUND`, `OUT_OF_STOCK`) caught and mapped to status codes in the route handler.
- **Svelte 5 runes only**: `$state`/`$derived`/`$props`/`$effect`, `onclick`-style attributes (no `on:click`, `export let`, `$:`). Runed store modules must be named `*.svelte.ts` and export a plain object with getters (`cart.count`). Components PascalCase; lib modules lowercase; import via `#lib/...` with explicit `.ts` (`import { cart } from "#lib/stores/cart.svelte.ts"`).
- **Web data loading**: SSR pages use `+page.server.ts` `PageServerLoad` with `#lib/api.ts` helpers that hit `API_INTERNAL_URL`; SSR failures degrade to `[]`/`null` then `error(404)`. Client-only pages fetch relative `/api` in `$effect`. Cart state persists to localStorage key `cart` (`Record<productId, qty>`), validated defensively on parse.
- **Tests build their own env literals** and forge auth via exported `adminToken`/`memberToken` + cookie constants rather than login round-trips.

## Important Files

- `apps/api/src/app.ts` — route wiring + admin middleware ordering
- `apps/api/src/db/schema.ts` / `apps/api/drizzle/` — schema & migrations (drizzle-kit config: `apps/api/drizzle.config.ts`)
- `apps/api/src/env.ts` — required env validation; `apps/api/src/lib/auth.ts`, `lib/member-session.ts` — auth
- `packages/shared/src/index.ts` — all cross-app types
- `apps/web/vite.config.ts` — SvelteKit config, Tailwind, `/api` dev proxy
- `apps/web/src/lib/api.ts`, `src/hooks.server.ts` (prod `/api` reverse proxy), `src/lib/stores/cart.svelte.ts`
- `docker-compose.yml` — mysql/mysql-test (default), minio (profile `dev`), api/web/migrate-seed (profile `deploy`; web host :3002, api host :8788)
- `.env.example` → copy to `.env`; all `ADMIN_*`, `BANK_*`, `S3_*` vars are required at API startup (see `env.ts`)

## Runtime/Tooling Preferences

- **Bun is the required runtime** (`engines.bun >=1.1`), for dev, tests, and Docker (`oven/bun:1`); SvelteKit uses adapter-bun (SSR server `apps/web/build/index.js`).
- **Single package manager**: Bun only; keep `bun.lock` committed (Docker installs use `--frozen-lockfile`).
- `apps/web/.npmrc` has `engine-strict=true`. Dockerfiles copy `package.json` files + `bun.lock` before installing, then copy sources — preserve that layer order.
- No CI config in repo; verification is local tests + `scripts/smoke.sh`.

## Testing & QA

- Panduan peta test, prasyarat/perintah, pola penulisan, kontrak error, dan troubleshooting: [docs/testing.md](docs/testing.md).
- Framework: `bun:test` (`apps/api/tests/`, ~8 files); run `cd apps/api && bun test`. The root `bun run test` runs `bun test apps/api/tests` but `runMigrations()` resolves `./drizzle` from cwd, so **run tests from `apps/api`** to avoid a missing-migrations failure.
- Tests hit **real MySQL** (`mysql-test` container, DSN hardcoded `mysql://root:root@localhost:3308/maranatha_test` in `tests/setup.ts`): full migrations + seed on `beforeAll`, `resetToSeed()` (`DELETE` + re-seed) between state-sensitive cases. No coverage tooling, no Playwright/E2E in-repo (only `scripts/smoke.sh`).
- Pattern: `buildApp({...}).request(path, init)` — add new API tests this way, asserting exact `{ error: "CODE" }` bodies and cookie behavior.
- Run `bun run check --filter web` (svelte-check) after touching web code; no equivalent exists for API — rely on editor diagnostics or `tsc --noEmit -p apps/api` if needed.
