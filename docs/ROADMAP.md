# Build roadmap

Phase 0 — Environment (in progress)
- [x] Inventory: Git, Node 24, npm 11, Docker, VS Code, Antigravity free plan
- [x] npm only (no pnpm); project folder chosen; empty Git repo on `main`
- [ ] Docker Desktop running; `docker compose up -d` healthy (Postgres + Redis)
- [ ] Repo foundation committed (this bundle)
- [ ] Antigravity opens the folder and reads AGENTS.md correctly (smoke test)

Phase 1 — Foundation
- Monorepo apps (`apps/web` Next.js, `apps/api` NestJS), shared packages
- Prisma schema for the full data model with all unique constraints
- Auth (register, login, refresh), role guards
- Seed: one year, two classes, three subjects, one professor per subject,
  sample students

Phase 2 — Structure (Admin)
- Years, classes, subjects, class-subject + professor assignment,
  enrolments with the R2 check

Phase 3 — Content (Professor)
- Skills with roadmap ordering, lessons, question bank,
  gate + optional test builder

Phase 4 — Game loop (Student)
- Subjects, roadmap UI, lesson player, completion XP, gate attempts with
  unlocking, XP ledger, levels, progress

Phase 5 — More game
- Optional tests, badges, leaderboards, professor progress views

Phase 6 — Live tests
- General tests: creation with skill list, lobby/presence, realtime start,
  shared countdown, auto-submit, results + CSV export

## Definition of done (whole app)

- Every frontend route exists, role-guarded, with loading/empty/error states
- Every backend route validates input, enforces role + scope, standard errors
- R1–R7 each fail safely via direct API calls, not only through the UI
- XP totals always equal the sum of XpTransactions
- A full-class general test ends with every attempt scored
- `docker compose up` starts the system from a clean checkout, seeded,
  in under five minutes
