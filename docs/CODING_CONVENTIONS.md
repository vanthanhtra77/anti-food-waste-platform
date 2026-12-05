# Coding Conventions & Engineering Standards

> **Project:** EcoRescue — Anti-Food Waste Platform (SEPR)  
> **Scope:** `backend/` (Node.js 20+/24, Express 4, MySQL 8.0 InnoDB) & `frontend/` (React 18, Vite 5, Tailwind CSS 3)

---

## 1. Naming Conventions

| Context | Convention | Examples |
|---|---|---|
| JS variables, functions, methods, hooks | `camelCase` | `availableStock`, `verifyQrToken()`, `useServerClock()` |
| React components, classes, errors | `PascalCase` | `ReservationModal.jsx`, `AppError`, `DiscoveryPage` |
| Module-level constants & env keys | `UPPER_SNAKE_CASE` | `BCRYPT_ROUNDS`, `MAX_VIOLATIONS_30D`, `QR_HMAC_SECRET` |
| REST API JSON payloads & query params | `snake_case` | `pickup_slot_id`, `available_stock`, `qr_token`, `discount_price` |
| MySQL tables, columns & enum values | `snake_case` / `UPPER_SNAKE_CASE` enums | `pickup_slots`, `expired_unsold_stock`, `CANCELLED_BY_SAFETY` |
| REST API URIs & route segments | `kebab-case` | `/api/v1/pickup-slots`, `/api/v1/orders/:id/confirm-handover` |
| Backend feature files | `<domain>.<layer>.js` | `orders.routes.js`, `orders.controller.js`, `orders.service.js`, `orders.repository.js` |

### Key Rules
- Always use `===` / `!==` (strict equality, enforced by ESLint `eqeqeq`).
- Prefer `const` over `let`; never use `var` (`no-var`, `prefer-const`).
- Prefix intentionally unused parameters (such as Express middleware arguments or catch bindings) with `_` (e.g., `_next`, `_err`).
- Do not include unused `import React from 'react'` in React 18 JSX files (automatic JSX transform is enabled in Vite).

---

## 2. Layered Architecture Rules (Backend)

All backend features under `backend/src/modules/<module>/` MUST follow strict unidirectional layering:

```text
routes -> middlewares -> controllers -> services -> repositories -> MySQL 8.0 (InnoDB)
```

1. **Routes (`*.routes.js`)**: Bind HTTP verbs, URI paths, authentication (`authMiddleware`), RBAC (`rbacMiddleware`), and idempotency (`idempotencyMiddleware`) to controller handlers. No business logic.
2. **Middlewares (`src/middlewares/`)**: Cross-cutting concerns only (JWT verification, role enforcement, `X-Server-Time` clock header, `Idempotency-Key` deduplication, centralized RFC 7807 `errorHandler`).
3. **Controllers (`*.controller.js`)**: Parse HTTP inputs (`req.params`, `req.query`, `req.body`, `req.user`), delegate to Services, and format HTTP status codes & JSON responses. **Zero raw SQL queries or transaction management in controllers.**
4. **Services (`*.service.js`)**: Enforce all domain invariants (`BR-01` .. `BR-08`), orchestrate ACID transactions via `withTransaction(async (conn) => ...)`, and throw structured `AppError` exceptions.
5. **Repositories (`*.repository.js`)**: Encapsulate all parameterized SQL queries (`?` placeholders exclusively — never string-interpolate user input into SQL).

### Concurrency & Locking Order (Deadlock Prevention)
Whenever a transaction locks multiple tables with `SELECT ... FOR UPDATE`, acquire row locks strictly in the canonical order:

```text
1. users          -> check account status & penalty_until (BR-06)
2. pickup_slots   -> verify slot window & max_capacity (BR-02)
3. products       -> verify ACTIVE status, expiry_time & available_stock (BR-01, BR-03)
```

- Background expiration sweeps (`src/worker/expirationWorker.js`) MUST use `SELECT ... FOR UPDATE SKIP LOCKED` and idempotent `INSERT IGNORE` on `penalty_logs` (`UNIQUE(order_id)`).
- Every stock mutation MUST preserve the 4-state stock conservation invariant (`BR-03`):
  `initial_stock = available_stock + reserved_stock + sold_stock + expired_unsold_stock`.

---

## 3. Formatting & Static Analysis Tooling

Root formatting configuration applies consistently across the entire repository:
- `.editorconfig`: UTF-8, `LF` line endings, 2-space indentation, trim trailing whitespace, final newline.
- `.prettierrc`: `singleQuote: true`, `semi: true`, `tabWidth: 2`, `trailingComma: "es5"`, `printWidth: 100`, `endOfLine: "lf"`.
- ESLint v9 flat config: `backend/eslint.config.js` (CommonJS + Node/Jest globals) and `frontend/eslint.config.js` (ESM + React 18 + React Hooks), paired with `eslint-config-prettier` and `--max-warnings 0`.

### Standard Commands

| Workspace | Check Lint | Auto-fix Lint | Check Formatting | Auto-format |
|---|---|---|---|---|
| `backend/` | `npm run lint` | `npm run lint:fix` | `npm run format:check` | `npm run format` |
| `frontend/` | `npm run lint` | `npm run lint:fix` | `npm run format:check` | `npm run format` |

Additional verification commands:
- Backend tests (real MySQL 8.0): `cd backend && npm run db:seed && npm test`
- Frontend production bundle: `cd frontend && npm run build`

---

## 4. Gitflow Branching & Conventional Commits

### Branching Strategy
- `main`: Always releasable production baseline. Protected; updated only via reviewed PRs from `develop` or hotfixes.
- `develop`: Primary integration branch for completed features.
- `feature/<short-slug>`: New functional modules or enhancements branched from `develop` (e.g., `feature/atomic-reservation`, `feature/merchant-pos-qr`).
- `fix/<short-slug>`: Bug fixes branched from `develop` (or `main` for urgent hotfixes).
- `docs/<short-slug>`: Documentation, architecture, or governance updates (e.g., `docs/coding-conventions`).

### Conventional Commits
Every commit message MUST follow `<type>(<optional-scope>): <imperative summary>`:

| Type | Purpose | Example |
|---|---|---|
| `feat` | New user-facing feature or endpoint | `feat(orders): add 3-table pessimistic lock reservation` |
| `fix` | Bug fix or invariant correction | `fix(checkin): enforce store ownership before COD handover` |
| `chore` | Tooling, CI/CD, dependencies, configs | `chore(ci): add ESLint, Prettier, and MySQL 8.0 workflow` |
| `test` | Integration/concurrency/security tests | `test(orders): verify 5 concurrent requests on 1 remaining item` |
| `docs` | Documentation & templates | `docs: add coding conventions and PR template` |
| `refactor` | Internal restructuring without behavior change | `refactor(merchant): extract 4-state stock transition helpers` |

---

## 5. Self-Review & Code Review Checklist

Before opening or approving any Pull Request, verify every item below:

- [ ] **Business Rules (`BR-01` .. `BR-08`):**
  - `BR-01`: Only `ACTIVE` products within `expiry_time` and before store `cut_off_time` can be reserved.
  - `BR-02`: `pickup_slots` capacity (`current_reserved <= max_capacity`) and time bounds are strictly enforced.
  - `BR-03`: 4-state stock conservation (`initial = available + reserved + sold + expired_unsold`) holds across reserve, cancel, handover, recall, and expiration.
  - `BR-04`: Food safety recall (`RECALLED`) cancels pending orders as `CANCELLED_BY_SAFETY` with 0 customer penalties and moves unsold stock to `expired_unsold_stock`.
  - `BR-05`: Free cancel (`NOW <= slot_end - 30m`) vs. late cancel (`> slot_end - 30m`, +1 `LATE_CANCEL` penalty) and merchant cancellation (`CANCELLED_BY_MERCHANT`) follow the exact policy matrix.
  - `BR-06`: 3 active violations within 30 days automatically apply a 7-day reservation ban (`penalty_until`); Admin `waive` restores eligibility cleanly.
  - `BR-07` & `BR-08`: 2-step QR check-in (`verify-qr` read-only check -> `confirm-handover` COD settlement) uses `crypto.timingSafeEqual`, checks store ownership, and prevents replay/double handover.
- [ ] **Security & SQL Injection:** Every MySQL query uses parameterized `?` bindings; no raw string concatenation in SQL; no hardcoded secrets or `.env` files committed.
- [ ] **Error Contract (RFC 7807):** All API errors return `Content-Type: application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `code`, and `timestamp`.
- [ ] **Architecture Boundaries:** No SQL in controllers, canonical lock order `users -> pickup_slots -> products` respected, and `Idempotency-Key` preserved on mutating reservation requests.
- [ ] **Quality Gates Passing:** `npm run lint` (0 errors, 0 warnings), `npm run format:check`, `npm test` (all Jest + Supertest suites green), and `npm run build` succeed cleanly.
