# AGENTS.md — rules for AI coding assistants (Antigravity and others)

Read this file and `docs/PROJECT_CONTEXT.md` before every task. They are the
durable context for this repo; do not rely on chat memory.

## Working rules

1. **One small task at a time.** Do only what the current task asks. Do not
   scaffold extra features, rename things, or refactor unrelated code.
2. **npm only.** This project uses npm workspaces (Node 24.x, npm 11.x).
   Never use pnpm or yarn, never create their lockfiles.
3. **Never commit secrets.** `.env` is local only. Only `.env.example`
   (names + local dev placeholders) belongs in Git.
4. **Rules R1–R7 in `docs/PROJECT_CONTEXT.md` are the product.** Enforce them
   in the database (unique constraints) and the API — never only in the UI.
5. **XP is server-side only.** The client never sends an XP amount. Every XP
   change writes an append-only `XpTransaction` in the same DB transaction.
6. **Correct answers never leave the server** before a test is submitted.
7. **Unapproved defaults stay configurable.** The working name, XP values,
   70% pass mark, optional-test daily limit, 30-minute gate cooldown, and
   "XP never removed" are proposals, not final decisions. Put them in
   settings/config, never hard-code them scattered through the code, and flag
   any task that depends on them.
8. **Verify before claiming done.** Run the relevant checks (typecheck, lint,
   tests, build) and report the exact commands and results. If a check was
   not run, say so.
9. **Report back** with: files changed, commands run + results, anything
   left unfinished or uncertain. Small commits, one concern per commit.

## Stack (from the project-context PDF)

- TypeScript everywhere; Next.js + React + Tailwind (`apps/web`)
- NestJS + Prisma + PostgreSQL (`apps/api`), REST under `/api/v1`
- Socket.IO for live general tests; Redis for timers/queues/cache
- Shared types/validation in `packages/`; Zod for payload validation
- Docker Compose for local PostgreSQL + Redis

Deviation already decided by the owner: **npm workspaces instead of the
PDF's pnpm + Turborepo.** Do not "fix" this back.
