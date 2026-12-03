# Writing a lesson

A lesson is a short explanation a student sees when they are stuck on a skill (after a run of
wrong answers, or when they tap **Help** in the worksheet player). There is one Markdown file per
skill in `packages/curriculum/lessons/`, named after the skill's slug: `add-within-5.md`.

Lessons are for young readers. Keep them short: a heading or two, a picture, three short steps,
and a couple of worked examples.

## The file

````markdown
---
skill: add-within-5
title: Adding up to 5
version: 1
exampleSeed: 5101
---

# Putting groups together

When we **add**, we put two groups together and count them all.

```visual
{ "kind": "objects", "groups": [{ "icon": "apple", "count": 2 }, { "icon": "apple", "count": 3 }], "arrangement": "line" }
```

$2 + 3 = 5$

# How to add

- Count the first group.
- Keep counting with the second group.
- The last number you say is the answer.

# Let’s try one

::example 1

::example 2
````

### Front matter

| Field         | Meaning                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `skill`       | The skill's slug. Must match the file name and a skill in the catalog.                                                         |
| `title`       | Shown at the top of the lesson. At most 80 characters.                                                                         |
| `version`     | A whole number from 1. **Bump it when you change what the lesson teaches** (see below).                                        |
| `exampleSeed` | Any whole number. Worked examples are generated from it, so they are the same every time. Change it to get different examples. |

### The body

Only this small subset of Markdown is allowed; anything else is an error from `pnpm catalog:check`.

| You write                   | You get                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `# Heading`                 | A section heading (one level only).                                                           |
| Lines of text               | A paragraph. Lines next to each other join into one paragraph; a blank line starts a new one. |
| `**bold**`                  | Bold text, inside any paragraph or list item.                                                 |
| `$3 + 2 = 5$`               | Math, typeset (LaTeX), inside any paragraph or list item. Read aloud as words.                |
| `- item`                    | A bulleted list.                                                                              |
| ` ```visual ` … ` ``` `     | A picture. The JSON is the same visual spec the generators use (below).                       |
| `::example 1` (or `2`, `3`) | A worked example at that difficulty (below).                                                  |

A lesson has at most 40 blocks.

### Pictures

The visual JSON is validated with the generators' own schema (`packages/generators/src/prompt.ts`),
so a lesson can show anything a problem can:

- `{ "kind": "objects", "groups": [{ "icon": "apple", "count": 3 }], "arrangement": "line" }`
- `{ "kind": "tenFrame", "filled": 4 }`
- `{ "kind": "numberLine", "min": 0, "max": 10, "step": 1, "points": [4, 7] }`
- `{ "kind": "baseTen", "hundreds": 0, "tens": 2, "ones": 3 }`

### Worked examples

`::example 2` asks the skill's generator for a problem at difficulty 2 and shows it with its
answer and step-by-step explanation, so the examples always look exactly like the practice the
student is doing. Example _n_ (counting from 0, in the order they appear in the file) uses the
seed `deriveSeed(exampleSeed, n)`. Only skills with a generator can have worked examples.

## Versions

The database keeps every version of a lesson. `pnpm catalog:sync` (and the seed) copies the
files in:

- A new `version` is stored as a new row and becomes the skill's active lesson; older versions
  are kept but switched off.
- Editing a file **without** bumping the version rewrites that version in place. That's fine for
  typos. For a real change, bump the version.
- Setting `version` back to an older number makes that version active again.
- Deleting a lesson file leaves the skill with no active lesson; the Help button is then hidden.

## Checking

```bash
pnpm catalog:check
```

prints `… N lesson(s)` when everything is valid, or every problem with its file and line number.
