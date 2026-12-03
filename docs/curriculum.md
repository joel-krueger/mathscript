# The skill catalog

The catalog lists every Common Core standard MathScript covers and the skills students practice
for each. It lives in `packages/curriculum/catalog/` as YAML, is checked by `pnpm catalog:check`
(also run in CI), and is copied into the database by `pnpm catalog:sync`.

```
packages/curriculum/catalog/
  standards.yaml   domains -> clusters -> standards
  grade-k.yaml     Kindergarten skills
  grade-1.yaml     Grade 1 skills (one file per grade, up to grade-8.yaml)
```

## Standards (`standards.yaml`)

Standards are grouped by domain and cluster. Descriptions are short plain-language summaries,
not the official wording.

```yaml
- domain: Counting and Cardinality
  code: K.CC
  clusters:
    - code: K.CC.B
      name: Count to tell the number of objects
      standards:
        - code: K.CC.B.5
          description: Count up to 20 objects arranged in a line, array, or circle to answer "how many?"
```

- The grade comes from the code prefix: `K` is kindergarten (grade 0), `1`–`8` are grades 1–8.
- Codes nest: a cluster code starts with its domain code (`K.CC` → `K.CC.B`), and a standard code
  starts with its cluster code (`K.CC.B` → `K.CC.B.5`). Sub-standards may end in a letter
  (`6.NS.C.6a`).

## Skills (`grade-*.yaml`)

A skill is one thing a student practices: one worksheet topic, one mastery score. A standard
usually has one to three skills.

```yaml
- slug: count-objects-to-10 # unique, lowercase-with-hyphens; never rename once synced
  standard: K.CC.B.5 # must be in standards.yaml, for this file's grade
  name: Count objects to 10 # shown to teachers, parents, and students (max 80 characters)
  sortOrder: 60 # order within the grade; unique per file
  generator: count-objects-to-10 # the problem generator (packages/generators)

- slug: compare-numbers-to-10
  standard: K.CC.C.7
  name: Compare numbers to 10
  sortOrder: 90
  generator: compare-numbers-to-10
  prerequisites: [count-objects-to-10] # skills to master first

- slug: count-objects-to-20
  standard: K.CC.B.5
  name: Count objects to 20
  sortOrder: 70
  status: pending # no generator yet
  prerequisites: [count-objects-to-10]
```

| Field           | Required | Notes                                                                                   |
| --------------- | -------- | --------------------------------------------------------------------------------------- |
| `slug`          | yes      | Permanent ID. Attempts and mastery refer to the skill, so don't rename or reuse a slug. |
| `standard`      | yes      | A code from `standards.yaml` for the same grade as the file.                            |
| `name`          | yes      | Short and friendly.                                                                     |
| `sortOrder`     | yes      | Integer; leave gaps (10, 20, 30…) so skills can be inserted later.                      |
| `generator`     | \*       | Generator key. A skill with a generator is **active** (worksheets can use it).          |
| `status`        | \*       | `pending` for a skill without a generator, or to hold back one that has one.            |
| `prerequisites` | no       | Slugs, from this grade or earlier grades.                                               |

\* Every skill needs either a `generator` or `status: pending`.

### Ordering

`sortOrder` orders skills within a grade, and the skill browser orders domains, clusters, and
standards by their first skill. Keep each grade's skills in Common Core domain order (for
kindergarten: CC, then OA, then NBT) so the tree reads naturally.

## Adding a skill

1. If its standard isn't in `standards.yaml` yet, add it under the right domain and cluster.
2. Add the skill to the grade's file with a new `slug` and a `sortOrder` between its neighbours.
3. List its prerequisites: the skills a student should master first. Keep the list short; the
   adaptive engine follows the chain.
4. If its generator doesn't exist yet, use `status: pending`.
5. Run `pnpm catalog:check`, then `pnpm catalog:sync` to update your dev database.

## What the checker enforces

- Valid YAML, known fields only (a typo like `prereqs:` is an error), well-formed codes and slugs.
- Unique standard codes and skill slugs (across all files), unique `sortOrder` per file.
- Every standard a skill names exists and is for that file's grade.
- Every prerequisite exists, isn't the skill itself, and isn't from a later grade.
- The prerequisites have **no cycles**. A cycle is reported as a path, for example
  `prerequisites form a cycle: a → c → b → a`.
- Every skill names a generator or is `status: pending`.

- Every active skill's generator exists in the generator registry
  (`packages/generators/src/generators/index.ts`). A key that's spelled wrong, or a generator
  that hasn't been written, fails `pnpm catalog:check` and CI.

All problems are reported at once, each with its file and slug. To add a generator, see
[writing-a-generator.md](writing-a-generator.md).

## Syncing to the database

`pnpm catalog:sync` (also run by `pnpm db:seed`) upserts standards, skills, and prerequisites so
the database matches the files. It is idempotent: a second run changes nothing. A skill removed
from the files is marked `inactive`, never deleted, because attempts and mastery records refer to
it. Standards removed from the file are left in place.

## Content status

| Grade        | File           | Status                                                      |
| ------------ | -------------- | ----------------------------------------------------------- |
| Kindergarten | `grade-k.yaml` | C1: CC, OA, NBT. 18 skills; the 5 M3 skills have generators |
| 1–8          | —              | Backlog C2–C9                                               |
