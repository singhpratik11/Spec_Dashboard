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
| `waw` | Compulsory WAW courses in the planner term, shown on the calendar only. |
| `specialisations` | Name and minimum (6) for each. |
| `planner` | The term shown in the planner, the minimum electives to keep in it (`minElectives`, or `null` for none), and the timeline's first and last day. |
| `courses` | One line per course. |
| `skipped` | Electives that ran in Terms 4 to 6 but were not taken, with their term and specialisations. Shown crossed out, never counted. |

For each course:

- `OPS`, `FIN`, `ECOM`, `ENT`, `MKT`, `LSTR`: `"mandatory"`, `"counts"`, or left out
- `compulsory`: `true` for a course everyone takes. It counts overall, never towards a specialisation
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
| `icon.svg` | Tab icon and header mark |
| `logic.test.js` | Tests |

## Deploy

It is a static site, so any static host works. On Vercel, import the repo, choose "Other" as the framework, and leave the build command and output directory empty. Or, from this folder:

```bash
npx vercel --prod
```

The page asks search engines not to index it, but anyone with the link can open it.
