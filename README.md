# My MBA Tracker

A personal page that shows whether my Operations and Finance specialisations are on track, which mandatory courses are left, and what changes if I drop a Term 6 course.

Plain HTML, CSS and JavaScript. No framework, build step or backend.

## Run it locally

The page loads `courses.json`, so it needs a local server. Opening `index.html` directly won't work.

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

Run the tests (Node 22.7 or later):

```bash
node --test
```

## Update courses.json

Every total on the page is counted from this file.

| Field | Meaning |
| --- | --- |
| `requiredTotal` | Minimum courses overall, currently 15. |
| `maxTotal` | Maximum courses overall, currently 18. |
| `countedSeparately` | Finished courses that are part of both limits but not listed, such as the Term 1 AI course. The page takes these off, so the listed courses need 14 to 17. |
| `specialisations.OPS.required`, `.FIN.required` | Minimum courses for each specialisation, currently 6. `null` shows "Requirement not confirmed". |
| `planner` | The term shown in the planner, and the timeline's first and last day. |
| `courses` | One line per course. |

For each course:

- `OPS` and `FIN`: `"mandatory"`, `"counts"` or `null`
- `status`: `"done"`, `"keep"`, `"undecided"` or `"drop"`
- `start` and `end`: `YYYY-MM-DD`, needed for planner-term courses
- `id`: unique, and best left unchanged, because saved choices use it

"Done" counts only `done`. "Planned" counts `done` and `keep`.

When a course finishes, change its status to `"done"`. The tests check the starting plan, so update their expected numbers too.

Planner choices and the job start date are saved only in your browser. "Reset to my plan" returns to the statuses in `courses.json`.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css` | Page and design |
| `app.js` | Draws the page and handles clicks |
| `logic.js` | Counting, dates and filters, with no page code |
| `courses.json` | All course data |
| `assets/` | Class of '27 logo, icon and background doodles |
| `logic.test.js` | Tests |

## Deploy

It is a static site, so any static host works. On Vercel, import the repo, choose "Other" as the framework, and leave the build command and output directory empty. Or, from this folder:

```bash
npx vercel --prod
```

The page asks search engines not to index it, but anyone with the link can open it.
