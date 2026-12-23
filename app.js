import {
  SPECS, TRACKED, CHOICES, validateData, applyChoices, computeTotals, courseLimits, verdict, countWord, termShortfall,
  standing, parseLocalDate, daysBetween, endsAfter, overlapGroups, freeStretches, filterCourses, joinNames,
} from "./logic.js";

const STORE_KEY = "mba-tracker";
const LABEL = { done: "Done", keep: "Keep", undecided: "Undecided", drop: "Drop" };
const STATE = { done: "Done", keep: "Planned", undecided: "Undecided", drop: "Dropped" };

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
const formatDate = (text) => dayMonth.format(parseLocalDate(text));
const formatRange = (start, end) => start.slice(0, 7) === end.slice(0, 7)
  ? `${Number(start.slice(8))} to ${formatDate(end)}` : `${formatDate(start)} to ${formatDate(end)}`;
const colour = (course) => (SPECS.find((s) => course[s]) ?? "none").toLowerCase();
/** The third stack: the specialisation worth watching beside the two being taken. */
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

  const compulsory = courses.filter((c) => c.compulsory).map((c) => c.name.split(":")[0]);
  const extra = standing(data, totals, EXTRA);
  const reachable = extra.planned >= extra.required && !data.specialisations[EXTRA].mandatoryNotTaken && !extra.complete;
  $("notes").replaceChildren(
    el("p", {}, extra.complete ? `This plan also completes ${specName(EXTRA)}. You can take two specialisations at most.`
      : reachable ? `Keep ${joinNames(extra.missing)} and you complete ${specName(EXTRA)} too. You can take two specialisations at most.` : ""),
    compulsory.length ? el("p", {}, `${joinNames(compulsory)} is compulsory, so it counts overall but not towards a specialisation.`) : "");
}

/** Which brick each course was last time, so only bricks that change move. */
let lastBricks = null;

/** One stack per specialisation. Height is the count, so the minimum is a line across them. */
function renderStacks(courses, totals) {
  const bricks = new Map();
  const shown = [...SPECS, EXTRA];
  const place = (node, row) => {
    node.style.gridRow = String(row);
    return node;
  };
  const weight = { done: 0, keep: 1, drop: 2, undecided: 3 };
  const rank = (c, spec) => weight[c.status] * 2 + (c[spec] === "mandatory" ? 0 : 1);
  const piles = shown.map((spec) => courses
    .filter((c) => c[spec] && (c.status !== "drop" || c[spec] === "mandatory"))
    .sort((a, b) => rank(a, spec) - rank(b, spec) || a.term - b.term));

  const required = shown.map((s) => data.specialisations[s].required);
  const line = required[0] !== null && required.every((r) => r === required[0]) ? required[0] : null;
  const levels = Math.max(line ?? 0, ...piles.map((p) => p.length));
  const row = (level) => 2 + levels - level + (line !== null && level <= line ? 1 : 0);

  const brick = (c, spec, level) => {
    const key = `${spec}:${c.id}`;
    const mandatory = c[spec] === "mandatory";
    const counted = c.status === "done" || c.status === "keep";
    const broken = mandatory && !counted && SPECS.includes(spec);
    const status = c.status === "done" ? "" : STATE[c.status];
    const words = mandatory ? `Mandatory${status ? `, ${status.toLowerCase()}` : ""}` : status;
    bricks.set(key, c.status);
    const moved = lastBricks !== null && lastBricks.get(key) !== c.status;
    return place(el("li", { className: `brick ${c.status}${broken ? " broken" : ""}${moved ? " land" : ""}` },
      el("div", {}, el("b", {}, c.name), words ? el("small", {}, words) : null,
        c.status === "done" ? el("span", { className: "sr" }, ", done") : null),
      counted ? el("span", { className: "level", "aria-hidden": "true" }, String(level)) : null), row(level));
  };

  $("stacks").replaceChildren(...shown.map((spec, i) => {
    const { done, planned, complete } = standing(data, totals, spec);
    const extra = spec === EXTRA;
    const tone = extra ? "none" : spec.toLowerCase();
    const say = extra ? (complete ? "Complete too" : "Not complete") : complete ? "On track" : "At risk";
    return el("section", { className: `stack ${tone}`, "aria-labelledby": `stack-${spec}` },
      place(el("div", { className: "stack-head" },
        el("h3", { id: `stack-${spec}` }, specName(spec)),
        el("p", {}, el("b", { className: complete || extra ? "" : "risk" }, say), `, ${done} done, ${planned} planned`)), 1),
      el("ul", { "aria-labelledby": `stack-${spec}` }, piles[i].map((c, n) => brick(c, spec, n + 1))),
      line === null ? null : place(el("p", { className: "minimum" }, el("span", {}, `Minimum ${line}`)), row(line) - 1));
  }));
  lastBricks = bricks;

  // Everything not in a stack, so no course is ever missing from this view.
  const rest = courses.filter((c) => !shown.some((s) => c[s]) && c.status !== "drop");
  $("rest").replaceChildren(
    el("h3", {}, "Counts overall only"),
    el("ul", {}, rest.map((c) => el("li", { className: `chip ${c.status}` }, el("b", {}, c.name),
      el("small", {}, c.compulsory ? "Compulsory, done" : STATE[c.status])))));
  $("others").replaceChildren(
    el("h3", {}, "Other specialisations"),
    el("ul", {}, TRACKED.slice(1).map((spec) => {
      const { done, required: need, missing, complete } = standing(data, totals, spec);
      return el("li", {}, el("b", {}, specName(spec)), el("span", {}, `${done} of ${need} done`),
        el("span", {}, complete ? "Complete" : missing.length ? `Mandatory not taken: ${joinNames(missing)}` : "Mandatory courses covered"));
    })));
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

function renderTimeline(courses) {
  const { start, end } = data.planner;
  const first = parseLocalDate(start);
  const total = daysBetween(first, parseLocalDate(end)) + 1;
  const percent = (days) => (days / total) * 100;
  const job = parseLocalDate(state.jobStart);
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
    ? late.length ? `${countWord(late.length)} course${late.length === 1 ? " ends" : "s end"} after your job starts.` : "Every course ends before your job starts."
    : clashes.length ? `${joinNames(clashes[0].map((c) => c.name))} overlap, and you plan to take both.`
    : shared.length ? `${countWord(shared.length)} ${shared.length === 1 ? "group" : "groups"} of electives share the same dates. WAW courses are compulsory.`
    : "No courses overlap.";
  $("job-note").textContent = note;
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
  renderStacks(courses, totals);
  renderLive(courses, totals);
  renderTimeline(courses);
  renderList(courses);
}

function start() {
  $("planner-title").textContent = `Term ${data.planner.term} planner`;
  $("timeline-title").textContent = `Term ${data.planner.term} calendar`;
  $("job-start").value = state.jobStart;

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
