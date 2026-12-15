# Contributing to SURGICOZ Desktop

Read [docs/DESKTOP_BRIEF.md](docs/DESKTOP_BRIEF.md) §3 ("Rules that must never be broken") before changing any code that touches money or stock. The full development guide is [docs/project/04-development.md](docs/project/04-development.md).

## Before you start
- One change per branch: `feature/<REQ-ID>-short-name` or `fix/<issue>-short-name`.
- If a money or stock rule is unclear, ask. Don't guess.

## Rules
1. Money is integer paisa. Never floats.
2. Every action that changes data runs in one `db.transaction` (opened in `ipc.ts`); services take `tx` and are synchronous.
3. Stock changes only through `moveStock`. Batch stock can't go below zero.
4. Never hard-delete sales, payments, purchases, returns, stock moves or batches. Use returns, reversals, `deleted_at` or status.
5. Validate every IPC input with Zod in the main process.
6. Write an `audit_log` row for the changes listed in Brief §3 rule 8.
7. After a write, screens refresh (`writes: true` on the handler).
8. The screens never touch the database or Node.
9. English only in the UI. Money `Rs 12,345`, dates `13 Dec 2026`, Karachi time.
10. No secrets and no personal ID data in the repo. The licence private key never enters this folder.

## Style
- TypeScript strict, ESLint clean (`pnpm lint`), `pnpm typecheck` clean.
- Names: services `verbNoun` (`createSale`), schemas `PascalCaseInput`, channels `group:action`.
- Comments explain why, and cite the brief section.
- Owner-facing errors: `throw new UserError("Plain sentence", "field")`.

## Tests
- Pure logic → `tests/unit`. Services → `tests/main` (seeded in-memory database via `tests/main/helpers.ts`). Main flows → `tests/e2e`.
- Run `pnpm test` and `pnpm test:e2e` before pushing. CI runs both on Windows.

## Schema changes
Edit `src/main/db/schema.ts`, run `pnpm db:generate --name <what>`, commit the SQL and snapshot, and add a test.

## Pull requests
Use the template. A PR is ready when it meets the Definition of Done in the development guide.
