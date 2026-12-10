# AI workflow (free-plan friendly)

The owner uses free-plan AI tools (Antigravity, "Hydrogen 4 high" at setup
time). Free plans have limited context/usage, so the repo carries the
context, not the chat.

## Rules of engagement

1. Every task starts from `AGENTS.md` + `docs/PROJECT_CONTEXT.md`.
2. One small, well-scoped task per prompt. Never "build the whole app".
3. Each task states: goal, files it may touch, rules that apply (R1–R7),
   and how to verify (exact commands).
4. The AI reports files changed + verification results; the owner reviews
   the diff before committing. Small commits, one concern each.
5. If a task depends on an unapproved default (name, XP values, pass mark,
   cooldowns), the AI flags it instead of silently deciding.

## Task template (copy/paste)

```text
Task: <one concrete outcome>
Context: Read AGENTS.md and docs/PROJECT_CONTEXT.md first.
Scope: Only touch <paths>. Do not change <protected paths>.
Rules: <e.g. R2, R6; XP server-side only; npm only>
Verify: Run <commands> and report results.
Report: Files changed, commands + results, anything unfinished/uncertain.
```

## Quality gates

- Typecheck, lint, and tests must pass before a commit is accepted.
- Rule tests: one automated test per rule R1–R7 as features land.
- No secrets in Git, ever. `.env` stays local.
