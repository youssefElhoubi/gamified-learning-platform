# Project context (distilled from the 16-page project-context PDF)

Source of truth: *Gamified Learning Platform — Full-Stack Project Context*
(2026-11-09). This file is the short, always-loaded version for AI tools.
If this file and the PDF disagree, stop and ask the owner.

## Concept

A student belongs to **one class for the school year**; that class decides
the subjects they see. Each subject is a visual **roadmap of skills** in
order. Each skill contains lessons; finishing a lesson earns XP. A **gate
test** at the end of a skill must be passed to unlock the next skill. An
**optional challenge test** offers extra XP and never blocks progress. A
professor can assign a **general test** over a list of skills, taken by all
students in the class **at the same time**, live, with a shared countdown
and automatic submission.

## The 7 non-negotiable rules

- **R1** Skills are per class + subject. A student only sees subjects taught
  to their class; API returns 403 outside that scope.
- **R2** One class per student per year: `UNIQUE Enrollment(studentId, schoolYearId)`.
- **R3** A class can have many subjects (`ClassSubject` link table).
- **R4** One professor per class-subject: `UNIQUE ClassSubject(classId, subjectId)`,
  with `professorId` on the link.
- **R5** A professor teaches exactly one subject (`ProfessorProfile.subjectId`,
  single required field). API rejects mismatched assignments.
- **R6** Progress is gated: skill N+1 stays LOCKED until skill N's gate test
  is PASSED. Lesson XP is awarded server-side, once per lesson per student.
- **R7** General test = one scheduled start, one duration, one attempt per
  enrolled student, server-driven start/countdown/auto-submit (Socket.IO).

## Roles

- **STUDENT** — own class only; lessons, gate/optional/live tests, XP,
  level, badges, class leaderboard.
- **PROFESSOR** — one subject only; builds skills/lessons/questions/tests,
  runs general tests for classes where they teach that subject.
- **ADMIN** — school structure: years, classes, subjects, assignments,
  accounts, enrolments, settings. Does not author content.

API checks role first (401 signed out, 403 wrong role), then ownership/scope
(403, never the data).

## Game loop

Skill states: `LOCKED → AVAILABLE → IN_PROGRESS → COMPLETED → MASTERED`
(mastered = gate + optional passed). Level is computed from total XP, never
stored as an editable field. Every XP change is an append-only
`XpTransaction`; totals must always equal the ledger sum.

### Unapproved defaults — proposals, not owner decisions

Working name "QuestLearn"; XP: lesson +20, perfect lesson quiz +10, gate
pass +50, optional pass +100, general complete +30 / pass +80, streak +5/day;
pass mark 70%; optional test max 1/day; 30-minute cooldown after a failed
gate; XP never removed on failure; Admin role as described above.
Keep all of these in settings/config until the owner confirms them.

## Data model (PostgreSQL + Prisma, UUID ids, createdAt/updatedAt)

User, SchoolYear, Class, Subject, Enrollment, ClassSubject,
ProfessorProfile, Skill (`UNIQUE(subjectId, order)`), Lesson, Question,
Test (GATE | OPTIONAL), GeneralTest + GeneralTestSkill,
StudentSkillProgress (`UNIQUE(studentId, skillId)`),
LessonCompletion (`UNIQUE(studentId, lessonId)`), TestAttempt,
XpTransaction, Badge / StudentBadge. Soft-delete only users/content, never
attempts or XP records.

## Architecture

Browser (Next.js) → REST `/api/v1` + WebSocket → NestJS API → Prisma →
PostgreSQL; Redis for timers, queues, cache, Socket.IO scaling.
The API is the single source of truth for XP, unlocking, and test timing.
Errors: `{ statusCode, error, message }`. Pagination: `?page=&limit=` →
`{ data, total, page, limit }`. Timestamps UTC ISO 8601.

Frontend: 45 route entries (public/auth, student, professor, admin).
Backend: full route list in the PDF §9; realtime events in the
`/general-tests` Socket.IO namespace. One attempt system serves gate,
optional, and general tests — do not build a second one.

## Security essentials

Server-side XP only; correct answers never sent before submission;
idempotency (repeat lesson completion / attempt submit → 409); every query
scoped by enrolment (student) or subject + ClassSubject (professor);
bcrypt cost 12; reset tokens 1 hour, single-use; login rate limit
10/15 min; Zod validation, unknown fields stripped; signed upload URLs.
