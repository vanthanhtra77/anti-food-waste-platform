## Description

<!-- Summarize what this Pull Request changes and why. Reference any related task or module. -->

- **Scope:** (e.g., `backend`, `frontend`, `database`, `ci/docs`)
- **Summary of Changes:**
  - ...

---

## Related Business Rules (BR-01 .. BR-08)

<!-- Check all business rules affected or verified by this PR -->

- [ ] **BR-01** — Active product validity, expiry guard & store cut-off time
- [ ] **BR-02** — Pickup slot time window & `max_capacity` reservation limit
- [ ] **BR-03** — 4-state stock conservation (`initial = available + reserved + sold + expired_unsold`)
- [ ] **BR-04** — Food safety emergency recall (`RECALLED` & `CANCELLED_BY_SAFETY`, 0 customer penalty)
- [ ] **BR-05** — Multi-actor cancellation matrix (Free Cancel / Late Cancel / Merchant Cancel)
- [ ] **BR-06** — Anti-abuse penalty tracking (3 active strikes / 30 days -> 7-day ban) & Admin waive
- [ ] **BR-07** — 2-step QR check-in separation (`verify-qr` vs. `confirm-handover` COD settlement)
- [ ] **BR-08** — HMAC-SHA256 QR integrity (`timingSafeEqual`), store ownership & anti-replay
- [ ] **N/A** — Tooling, documentation, or non-domain refactor

---

## Verification

<!-- Confirm all automated quality gates passed locally -->

- [ ] Backend ESLint: `cd backend && npm run lint` (0 errors, 0 warnings)
- [ ] Backend Prettier: `cd backend && npm run format:check`
- [ ] Backend MySQL Integration Tests: `cd backend && npm run db:seed && npm test`
- [ ] Frontend ESLint: `cd frontend && npm run lint` (0 errors, 0 warnings)
- [ ] Frontend Prettier: `cd frontend && npm run format:check`
- [ ] Frontend Production Build: `cd frontend && npm run build`

---

## Code Review Checklist

- [ ] Follows `docs/CODING_CONVENTIONS.md` naming (`camelCase`, `PascalCase`, `snake_case` API/DB, `kebab-case` URIs).
- [ ] Preserves strict layered boundaries (`routes -> middlewares -> controllers -> services -> repositories`); no raw SQL in controllers.
- [ ] Multi-table row locks follow canonical order `users -> pickup_slots -> products` (no deadlock risk).
- [ ] All SQL statements use parameterized `?` placeholders (no SQL injection vectors).
- [ ] Error responses conform to IETF RFC 7807 (`application/problem+json`).
- [ ] No secrets, credentials, `.env` files, or debug artifacts committed.
- [ ] Commit messages follow Conventional Commits (`feat`, `fix`, `chore`, `test`, `docs`, `refactor`).
