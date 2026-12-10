# Gamified Learning Platform

Learn by playing: a skill roadmap per class and subject, lessons, XP,
gate tests that unlock the next skill, optional challenge tests, and live
whole-class general tests. Roles: student, professor, admin.

Working name in the design doc is "QuestLearn" — not final.

## Stack

TypeScript · Next.js + React + Tailwind (`apps/web`) ·
NestJS + Prisma + PostgreSQL (`apps/api`) · Socket.IO · Redis ·
npm workspaces (Node 24.x, npm 11.x)

## Local development

Prerequisites: Node 24.x, npm 11.x, Docker Desktop running.

```powershell
Copy-Item .env.example .env
docker compose up -d
docker compose ps
npm install
```

PostgreSQL is on host port **5433** and Redis on **6380** (avoids clashing
with other local projects). See `.env.example`.

## Docs

- `docs/PROJECT_CONTEXT.md` — rules R1–R7, roles, game loop, data model
- `docs/ROADMAP.md` — build phases and definition of done
- `docs/AI_WORKFLOW.md` — how AI assistants are used on this project
- `AGENTS.md` — binding rules for AI coding assistants
