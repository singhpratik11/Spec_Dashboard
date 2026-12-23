import {
  SPECS, TRACKED, CHOICES, validateData, applyChoices, computeTotals, courseLimits, verdict, countWord, termShortfall, correctedJobDate, skippedIn,
  standing, parseLocalDate, daysBetween, endsAfter, overlapGroups, freeStretches, filterCourses, joinNames,
} from "./logic.js";

const STORE_KEY = "mba-tracker";
const LABEL = { done: "Done", keep: "Keep", undecided: "Undecided", drop: "Drop" };
const STATE = { done: "Done", keep: "Planned", undecided: "Undecided", drop: "Dropped", skipped: "Skipped" };

const $ = (id) => document.getElementById(id);

/** Tiny element builder. Text is always set as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== ""));
  return node;
}

const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const longDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (text) => dayMonth.format(parseLocalDate(text));
const formatRange = (start, end) => start.slice(0, 7) === end.slice(0, 7)
  ? `${Number(start.slice(8))} to ${formatDate(end)}` : `${formatDate(start)} to ${formatDate(end)}`;
const colour = (course) => (SPECS.find((s) => course[s]) ?? "none").toLowerCase();
/** Named in the list and filters beside the two being taken. */
const EXTRA = TRACKED[0];
const specName = (spec) => data.specialisations[spec].name;

// Storage can be blocked or full. The page keeps working either way.
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    return {
      choices: saved?.choices && typeof saved.choices === "object" ? saved.choices : {},
      jobStart: parseLocalDate(saved?.jobStart) ? saved.jobStart : "",
    };
  } catch {
    return { choices: {}, jobStart: "" };
  }
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ choices: state.choices, jobStart: state.jobStart }));
  } catch { /* Choices last until the page closes. */ }
}

let data;
const state = { ...load(), query: "", spec: "all", term: "all" };
const current = () => applyChoices(data.courses, state.choices);
const inTerm = (courses) => courses.filter((c) => c.term === data.planner.term);

/** A row of radio buttons drawn as one control, so arrow keys work for free. */
function segmented({ name, legend, hideLegend, options, value, onChange }) {
  return el("fieldset", {},
    el("legend", { className: hideLegend ? "sr" : "" }, legend),
    el("div", { className: "segmented" }, options.map(([key, text]) =>
      el("label", {},
        el("input", { type: "radio", name, value: key, checked: key === value, onchange: () => onChange(key) }),
        el("span", {}, text))))
  );
}

function countsFor(course) {
  if (course.compulsory) return "Compulsory, counts overall only";
  const specs = [...SPECS, EXTRA].filter((s) => course[s]);
  return specs.length
    ? specs.map((s) => (course[s] === "mandatory" ? `${specName(s)} (mandatory)` : specName(s))).join(", ")
    : "Overall only";
}

function renderHero(courses, totals) {
  const { state: mood, title, detail } = verdict(data, courses);
  $("verdict").closest(".hero").className = `hero ${mood}`;
  if ($("verdict").textContent !== title) $("verdict").textContent = title;
  if ($("detail").textContent !== detail) $("detail").textContent = detail;

  const { min, max } = courseLimits(data);
  $("facts").replaceChildren(
    el("span", {}, el("b", {}, `${totals.done} of ${min}`), " courses done"),
    el("span", {}, el("b", {}, String(totals.planned)), ` planned, ${max} maximum`),
    el("span", {}, el("b", {}, String(totals.planned * data.creditsPerCourse)), " credits planned"));

}

/** Each course's last status, so only blocks that change move. */
let lastBlocks = null;

/** Two lanes for the specialisations being taken, one for everything else. Green always means done. */
function renderLanes(courses, totals) {
  const seen = new Map();
  const weight = { done: 0, keep: 1, undecided: 2, drop: 3 };
  const counted = (c) => c.status === "done" || c.status === "keep";

  const block = (c, spec) => {
    // In the third lane a course can still be mandatory for a specialisation not being taken.
    const other = spec ? null : TRACKED.find((s) => c[s] === "mandatory");
    const mandatory = c.compulsory ? "Compulsory" : spec && c[spec] === "mandatory" ? "Mandatory"
      : other ? `Mandatory for ${specName(other)}` : "";
    const words = mandatory ? `${mandatory}, ${STATE[c.status].toLowerCase()}` : STATE[c.status];
    seen.set(c.id, c.status);
    const moved = lastBlocks !== null && lastBlocks.get(c.id) !== c.status;
    return el("li", { className: `block ${c.status}${mandatory.startsWith("Mandatory") ? " mandatory" : ""}${spec && mandatory && !counted(c) ? " broken" : ""}${moved ? " land" : ""}` },
      el("b", {}, c.name.split(":")[0]), el("small", {}, words));
  };
  const lane = (spec, own) => {
    const { done, planned, required, missing, complete } = standing(data, totals, spec);
    const lacking = (c) => c[spec] === "mandatory" && !counted(c);
    const inside = own.filter((c) => counted(c) || lacking(c));
    const open = Math.max(0, (required ?? 0) - inside.length);
    const rows = [
      ...inside.map((c) => block(c, spec)),
      ...Array.from({ length: open }, () => el("li", { className: "block open" }, el("b", {}, "One more needed"))),
    ];
    // The line sits after the minimum, or after everything that counts when that is less.
    if (required) rows.splice(required, 0, el("li", { className: "minimum" }, el("span", {}, `Minimum ${required}`)));
    rows.push(...own.filter((c) => !counted(c) && !lacking(c)).map((c) => block(c, spec)),
      ...skippedIn(data, spec).map((c) => el("li", { className: "block drop skipped" }, el("b", {}, c.name), el("small", {}, `Skipped, Term ${c.term}`))));
    const note = done >= required && complete ? "Complete"
      : complete ? `On track, ${planned - done} planned`
      : missing.length ? `At risk, ${joinNames(missing)} missing` : `At risk, ${required - planned} short`;
    return { spec, rows, name: specName(spec), tone: spec.toLowerCase(), risk: !complete, note, count: required ? `${done} of ${required} done` : `${done} done` };
  };

  const sorted = [...courses].sort((a, b) => weight[a.status] - weight[b.status] || a.term - b.term);
  const lanes = SPECS.map((spec) => lane(spec, sorted.filter((c) => c[spec])));
  const extra = sorted.filter((c) => !SPECS.some((s) => c[s]));
  lanes.push({
    spec: "extra", rows: extra.map((c) => block(c, null)), name: "Additional", tone: "none", risk: false,
    note: "For the total only", count: `${extra.filter((c) => c.status === "done").length} done`,
  });
  const depth = Math.max(...lanes.slice(0, SPECS.length).map((l) => l.rows.length)) + 1;
  $("lanes").style.setProperty("--depth", depth);
  $("lanes").replaceChildren(...lanes.map((l) => el("section", { className: `lane ${l.tone}`, "aria-labelledby": `lane-${l.spec}` },
    el("div", { className: "lane-head" },
      el("h3", { id: `lane-${l.spec}` }, l.name),
      el("p", { className: "lane-count" }, l.count),
      el("p", { className: l.risk ? "risk" : "" }, l.note)),
    el("ul", {}, l.rows))));
  lastBlocks = seen;
}

/** Specialisations not being taken: the mandatory course, then every elective that counts, taken or not. */
function renderOthers(courses, totals) {
  const plan = { keep: "you plan to take it", undecided: "you are undecided", drop: "dropped in your plan" };
  const order = ["done", "keep", "undecided", "drop", "skipped"];
  $("others").replaceChildren(...TRACKED.map((spec) => {
    const { done } = totals.specs[spec];
    const all = [...courses.filter((c) => c[spec]), ...skippedIn(data, spec).map((c) => ({ ...c, status: "skipped" }))]
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.term - b.term);
    const must = all.filter((c) => c[spec] === "mandatory").map((c) => {
      const [tone, text] = c.status === "done" ? ["done", "Done"]
        : c.status === "skipped" ? ["missed", `Missed in Term ${c.term}`]
        : ["ahead", `Scheduled in Term ${c.term}, ${plan[c.status]}`];
      return el("li", { className: `must ${tone}${c.status === "drop" ? " dropped" : ""}` }, el("b", {}, c.name), el("small", {}, text));
    });
    return el("section", { className: "other", "aria-labelledby": `other-${spec}` },
      el("h3", { id: `other-${spec}` }, specName(spec)),
      el("p", { className: "other-count" }, `${done} ${done === 1 ? "course" : "courses"} done`),
      el("h4", {}, must.length === 1 ? "Mandatory course" : "Mandatory courses"),
      el("ul", {}, must),
      el("h4", {}, "All other courses"),
      el("ul", { className: "taken" }, all.filter((c) => c[spec] !== "mandatory").map((c) =>
        el("li", { className: c.status }, el("b", {}, c.name),
          c.status === "done" ? el("span", { className: "sr" }, ", done") : c.status === "skipped" ? [el("span", { className: "sr" }, ", skipped"), el("small", {}, ` Term ${c.term}`)]
            : el("small", {}, ` ${STATE[c.status]}, Term ${c.term}`)))));
  }));
}

function renderLive(courses, totals) {
  const { max } = courseLimits(data);
  const { state: mood, title, detail } = verdict(data, courses);
  const room = max - totals.planned;
  const text = mood === "risk" ? `${title}. ${detail}`
    : room > 0 ? `Room for ${countWord(room).toLowerCase()} more ${room === 1 ? "course" : "courses"}.`
    : "Your plan is full.";
  const short = termShortfall(data, courses);
  const { term } = data.planner;
  $("term-note").hidden = !short?.conflict;
  $("term-note").textContent = short?.conflict
    ? `Keeping ${short.min} would make ${short.total} courses, above the maximum of ${short.max}. Ask the programme office which rule applies.` : "";
  $("live").replaceChildren(
    short ? el("p", { className: "say risk" }, `Term ${term} needs at least ${short.min} electives. You keep ${short.kept}.`) : "",
    el("p", { className: mood === "risk" ? "say risk" : "say" }, text),
    el("p", { className: "nums" },
      el("span", {}, "Planned ", el("b", {}, String(totals.planned))),
      SPECS.map((s) => el("span", {}, `${specName(s)} `, el("b", {}, String(totals.specs[s].planned))))));
}

/** Built once per reset, so keyboard focus survives every choice. */
function renderPlanner() {
  $("planner").replaceChildren(...inTerm(current()).map((c) =>
    el("div", { className: "row" },
      el("div", {},
        el("h3", {}, c.name),
        el("p", {}, `${formatRange(c.start, c.end)}. `,
          el("span", { className: `counts ${colour(c)}` }, countsFor(c)))),
      c.status === "done" ? el("p", {}, "Done")
        : segmented({
          name: `choice-${c.id}`, legend: c.name, hideLegend: true, value: c.status,
          options: CHOICES.map((k) => [k, LABEL[k]]),
          onChange: (choice) => choose(c.id, choice),
        }))));
}

function choose(id, choice) {
  // Only differences are stored, so later edits to courses.json still show up.
  if (data.courses.find((c) => c.id === id).status === choice) delete state.choices[id];
  else state.choices[id] = choice;
  save();
  render();
}

function setJobStart(value) {
  $("job-start").value = value;
  state.jobStart = value;
  save();
  renderTimeline(current());
  $("job-start").focus();
}

function renderTimeline(courses) {
  const { start, end } = data.planner;
  const first = parseLocalDate(start);
  const total = daysBetween(first, parseLocalDate(end)) + 1;
  const percent = (days) => (days / total) * 100;
  const corrected = correctedJobDate(state.jobStart, start);
  // A date before the term is a slip, so it must not mark every course as late.
  const job = corrected ? null : parseLocalDate(state.jobStart);
  const jobDay = job ? daysBetween(first, job) : -1;
  const term = inTerm(courses);
  const place = (node, values) => {
    for (const [key, value] of Object.entries(values)) node.style.setProperty(`--${key}`, value);
    return node;
  };

  const weeks = Array.from({ length: Math.ceil(total / 7) }, (_, i) => {
    const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i * 7);
    return place(el("span", { className: "week", "aria-hidden": "true" }, dayMonth.format(day)), { at: percent(i * 7) });
  });
  const waw = data.waw ?? [];
  const free = freeStretches([...term, ...waw], start, end).map(({ from, days }) =>
    place(el("li", { className: "free" }, `Free for ${days} days`),
      { at: percent(from), len: percent(days) }));
  const slots = overlapGroups(term).flatMap((group) => group.map((c, lane) => {
    const from = daysBetween(first, parseLocalDate(c.start));
    const others = group.filter((o) => o !== c).map((o) => o.name);
    return place(
      el("li", { className: `slot ${colour(c)} ${c.status}` },
        el("b", {}, c.name),
        el("span", {}, el("span", { className: "sr" }, `${formatRange(c.start, c.end)}. `), STATE[c.status],
          others.length ? el("span", { className: "sr" }, `. Overlaps ${joinNames(others)}`) : null,
          endsAfter(c, job) ? el("span", { className: "late" }, "After job start") : null)),
      { at: percent(from), len: percent(daysBetween(parseLocalDate(c.start), parseLocalDate(c.end)) + 1), lane, of: group.length });
  }));
  const wawSlots = waw.map((w) => place(
    el("li", { className: "slot waw" }, el("b", {}, w.name),
      el("span", {}, `WAW, ${formatRange(w.start, w.end)}`, endsAfter(w, job) ? el("span", { className: "late" }, "After job start") : null)),
    { at: percent(daysBetween(first, parseLocalDate(w.start))), len: percent(daysBetween(parseLocalDate(w.start), parseLocalDate(w.end)) + 1), lane: 0, of: 1 }));
  const line = jobDay >= 0 && jobDay < total
    ? place(el("div", { className: jobDay > total * 0.8 ? "job-line flip" : "job-line", "aria-hidden": "true" },
      el("span", {}, "Job", el("span", { className: "more" }, ` starts ${dayMonth.format(job)}`))), { at: percent(jobDay) })
    : null;
  $("timeline").replaceChildren(el("div", { className: "cal" },
    el("div", { className: "cal-in" }, weeks, line, el("ul", { className: "electives" }, slots), el("ul", { className: "waws", "aria-label": "Compulsory WAW courses" }, wawSlots), el("ul", {}, free))));

  const active = [...term.filter((c) => c.status !== "drop"), ...waw];
  const late = active.filter((c) => endsAfter(c, job));
  const clashes = overlapGroups(term).filter((g) => g.filter((c) => c.status === "keep" || c.status === "done").length > 1);
  const shared = overlapGroups(term).filter((g) => g.length > 1);
  const note = job
    ? late.length ? `${countWord(late.length)} course${late.length === 1 ? " ends" : "s end"} after your job starts.` : `Every course ends before ${longDate.format(job)}.`
    : clashes.length ? `${joinNames(clashes[0].map((c) => c.name))} overlap, and you plan to take both.`
    : shared.length ? `${countWord(shared.length)} ${shared.length === 1 ? "group" : "groups"} of electives share the same dates. WAW courses are compulsory.`
    : "No courses overlap.";
  $("job-note").replaceChildren(...(corrected ? [
    `${longDate.format(parseLocalDate(state.jobStart))} is before Term ${data.planner.term} starts. Check the year. `,
    el("button", { type: "button", className: "button", onclick: () => setJobStart(corrected) }, `Use ${longDate.format(parseLocalDate(corrected))}`),
  ] : [note]));
  $("job-note").className = late.length || (!job && clashes.length) ? "sub late" : "sub";
  $("job-clear").hidden = !$("job-start").value;
}

function renderList(courses) {
  const found = filterCourses(courses, state);
  $("count").textContent = `Showing ${found.length} of ${courses.length}`;
  $("list").replaceChildren(...(found.length ? found.map((c) =>
    el("li", { className: "item" },
      el("h3", {}, c.name), el("span", {}, STATE[c.status]),
      el("span", {}, `${c.professor}. `, el("span", { className: `counts ${colour(c)}` }, countsFor(c))),
      el("span", {}, `Term ${c.term}`)))
    : [el("li", { className: "empty" }, el("p", {}, "No courses match."),
      el("button", { type: "button", className: "button", onclick: clearFilters }, "Clear filters"))]));
}

function renderFilters() {
  const terms = [...new Set(data.courses.map((c) => c.term))].sort((a, b) => a - b);
  const update = (key) => (value) => { state[key] = value; renderList(current()); };
  $("filter-spec").replaceChildren(segmented({
    name: "spec", legend: "Specialisation", value: state.spec, onChange: update("spec"),
    options: [["all", "All"], ...SPECS.map((s) => [s, data.specialisations[s].name]), [EXTRA, "E-Com"], ["neither", "Neither"]],
  }));
  $("filter-term").replaceChildren(segmented({
    name: "term", legend: "Term", value: state.term, onChange: update("term"),
    options: [["all", "All"], ...terms.map((t) => [String(t), String(t)])],
  }));
}

function clearFilters() {
  Object.assign(state, { query: "", spec: "all", term: "all" });
  $("search").value = "";
  renderFilters();
  renderList(current());
  $("search").focus();
}

function render() {
  const courses = current();
  const totals = computeTotals(courses);
  renderHero(courses, totals);
  renderLanes(courses, totals);
  renderOthers(courses, totals);
  renderLive(courses, totals);
  renderTimeline(courses);
  renderList(courses);
}

function start() {
  $("planner-title").textContent = `Term ${data.planner.term} planner`;
  $("timeline-title").textContent = `Term ${data.planner.term} calendar`;
  $("job-start").value = state.jobStart;
  $("job-start").min = data.planner.start;

  $("reset").addEventListener("click", () => {
    state.choices = {};
    save();
    renderPlanner();
    render();
  });
  $("job-start").addEventListener("input", (event) => {
    state.jobStart = parseLocalDate(event.target.value) ? event.target.value : "";
    save();
    renderTimeline(current());
  });
  $("job-clear").addEventListener("click", () => {
    $("job-start").value = state.jobStart = "";
    save();
    renderTimeline(current());
    $("job-start").focus();
  });
  $("search").addEventListener("input", (event) => {
    state.query = event.target.value;
    renderList(current());
  });

  renderPlanner();
  renderFilters();
  render();
  $("message").hidden = true;
  $("main").hidden = false;
}

function fail(message) {
  $("message").textContent = message;
}

async function init() {
  try {
    const response = await fetch("courses.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`status ${response.status}`);
    data = await response.json();
  } catch (error) {
    console.error(error);
    fail(error instanceof SyntaxError
      ? "courses.json has a typing mistake, so it can’t be read. Look for a missing comma or quote."
      : "Your courses didn’t load. Check that courses.json is next to index.html, then refresh.");
    return;
  }
  const problems = validateData(data);
  if (problems.length) fail(`courses.json needs a fix: ${problems.slice(0, 3).join(". ")}.`);
  else start();
}

init();
