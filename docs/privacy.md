# Privacy and data decisions

Decisions from task T1.11, made with the product owner on 2026-12-02. They build on the consent model in `PLAN.md`
section 7 (decision 1): in v1 only schools bring students in, and consent comes from the school.

This file records product decisions. It is not legal advice; have it reviewed before launch (see "Risks" below).

## Decisions

| Topic                 | Decision                                                                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Retention             | **Keep everything indefinitely**: attempts, ended enrollments, archived classes, and inactive accounts. Nothing is deleted automatically except expired sessions, invites, transfer codes, and password-reset/deletion codes.                                        |
| Deletion requests     | **Deletion removes everything** about the student: profile, enrollments, skill state, worksheets, items, attempts, flags, and parent links. Before anything is deleted, the request is **verified with a second factor directly with the parent or student**.        |
| Teacher sign-up terms | **Placeholder wording in place** (T2.3): `TEACHER_TERMS` in `packages/shared/src/auth.ts`, where a teacher confirms they have school authorization. The accepted version and time are stored on the user (`terms_version`, `terms_accepted_at`). Needs legal review. |
| Age policy            | **One policy covers everyone.** Students 13 and older (some grade 6–8 students) get the same protections as children under 13.                                                                                                                                       |

## How deletion works (implemented in T12.10)

1. A parent asks to delete a linked child's data, from their account or by contacting support.
2. The request is confirmed with a one-time code sent to the parent's verified email (a second factor on top of their
   login). Nothing is deleted until the code is entered.
3. The child's data is deleted from every table in one transaction, and the deletion is logged without the child's name
   (who requested it, when, and a hashed student ID).
4. Adult accounts (teachers and parents) can be deleted the same way, verified by a code sent to their own email.

## Still open

- **Students with no linked parent.** Students have no email or phone, so there is no channel for a second factor with
  the student directly, and not every student has a linked parent. Who can request deletion for them, and how is it
  verified?
- **Requests from the school.** Under the school-consent model the school, not the parent, controls the data. Can a
  teacher or school request deletion (for example for a whole class at the end of a contract), and how is it verified?
- **Backups.** Deleted data stays in backups until they rotate: nightly backups are kept 14 days by default
  (`BACKUP_KEEP_DAYS`, `docs/operations.md`). Say so in the privacy notice, and keep copies off the machine on the same
  schedule. On the self-hosted setup the offsite copy mirrors the same 14 days (docs/deploy.md).
- **Logs and error reports.** Request logs (ids and status codes, no names or bodies) are kept 30 days in Loki on the
  monitoring VM. Error reports (type, message with emails removed, stack, route pattern, request id; for browser
  errors also the page path without ids and the browser name) are kept 90 days in self-hosted GlitchTip. Both stay on
  our own hardware (docs/deploy.md). List them in the privacy notice.

## Risks to review before launch

- **Indefinite retention.** The amended COPPA rule (2025) requires operators to keep a written data retention policy and
  to keep children's data only as long as reasonably necessary for the purpose it was collected for; indefinite retention
  is not allowed. Several state student-privacy laws also require deleting student data when the school asks or the
  contract ends. "Keep everything forever" likely needs to become a time limit (for example, delete a student's data a set
  number of years after their last active enrollment) before launch.
- **Teacher sign-up terms.** School authorization is the basis for consent, so the terms need a review before any real
  students are added. The current wording (version `draft-2026-12-02`) is a placeholder; bump the version when it changes so acceptance can be re-requested.
