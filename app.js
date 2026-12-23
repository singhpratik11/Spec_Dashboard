import {
  SPECS, CHOICES, validateData, applyChoices, computeTotals, courseLimits, verdict, countWord,
  countsTwice, parseLocalDate, daysBetween, endsAfter, overlapGroups, freeStretches, filterCourses, joinNames,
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
const isBoth = (course) => SPECS.every((s) => course[s]);
const colour = (course) => (SPECS.find((s) => course[s]) ?? "none").toLowerCase();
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
  const specs = SPECS.filter((s) => course[s]);
  if (!specs.length) return "Neither";
  const names = joinNames(specs.map(specName));
  return specs.some((s) => course[s] === "mandatory") ? `${names}, mandatory` : names;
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

  const separate = data.countedSeparately;
  const doubled = countsTwice(courses);
  $("notes").replaceChildren(
    doubled.length ? el("p", {}, `${joinNames(doubled.map((c) => c.name.split(":")[0]))} counts in both. Double counting still needs confirming.`) : "",
    separate.courses ? el("p", {}, `Your ${separate.name} is done and not shown. With it, the limits are ${data.requiredTotal} and ${data.maxTotal}.`) : "");
}

/** Which brick each course was last time, so only bricks that change move. */
let lastBricks = null;

/** Two stacks on a shared base. Height is the count, so the minimum is a line across both. */
function renderStacks(courses, totals) {
  const bricks = new Map();
  const place = (node, row, column) => {
    node.style.gridArea = `${row} / ${column}`;
    return node;
  };
  const brick = (c, spec, order) => {
    const mandatory = Boolean(spec) && c[spec] === "mandatory";
    const broken = mandatory && (c.status === "drop" || c.status === "undecided");
    const words = [mandatory ? "Mandatory" : "", c.status === "done" ? "" : mandatory ? STATE[c.status].toLowerCase() : STATE[c.status]].filter(Boolean).join(", ");
    bricks.set(c.id, c.status);
    const moved = lastBricks === null || lastBricks.get(c.id) !== c.status;
    const node = el("li", { className: `brick ${c.status}${broken ? " broken" : ""}${moved ? " land" : ""}` },
      el("b", {}, c.name), words ? el("small", {}, words) : null,
      c.status === "done" ? el("span", { className: "sr" }, ", done") : null);
    node.style.setProperty("--i", lastBricks === null ? order : 0);
    return node;
  };
  const weight = { done: 0, keep: 1, drop: 2, undecided: 3 };
  const pile = (own, spec) => own
    .filter((c) => c.status !== "drop" || (spec && c[spec] === "mandatory"))
    .sort((a, b) => weight[a.status] - weight[b.status] || (b[spec] === "mandatory") - (a[spec] === "mandatory") || a.term - b.term);

  const base = countsTwice(courses);
  const piles = SPECS.map((spec) => pile(courses.filter((c) => c[spec] && !isBoth(c)), spec));
  const required = SPECS.map((s) => data.specialisations[s].required);
  const line = required[0] !== null && required.every((r) => r === required[0]) ? required[0] : null;
  const levels = Math.max(line ?? 0, ...piles.map((p) => p.length + base.length));
  const row = (level) => 2 + levels - level + (line !== null && level <= line ? 1 : 0);

  const heads = SPECS.map((spec, i) => {
    const t = totals.specs[spec];
    const need = data.specialisations[spec].required;
    const risk = t.mandatoryMissing.length > 0 || (need !== null && t.planned < need);
    return place(el("div", { className: `stack-head ${spec.toLowerCase()}` },
      el("h3", { id: `stack-${spec}` }, specName(spec)),
      el("p", {}, el("b", { className: risk ? "risk" : "" }, risk ? "At risk" : "On track"),
        `, ${t.done} done, ${t.planned} planned`)), 1, i + 1);
  });
  const pair = el("div", { className: "pair" }, heads,
    SPECS.map((spec, i) => el("ul", { className: spec.toLowerCase(), "aria-labelledby": `stack-${spec}` },
      i === 0 ? base.map((c, n) => {
        bricks.set(c.id, c.status);
        const node = el("li", { className: `brick base ${c.status}${lastBricks === null ? " land" : ""}` },
          el("b", {}, c.name.split(":")[0]),
          el("small", {}, `${SPECS.every((s) => c[s] === "mandatory") ? "Mandatory" : "Counts"} in both${c.status === "done" ? "" : `, ${STATE[c.status].toLowerCase()}`}`));
        node.style.setProperty("--i", n);
        return place(node, row(n + 1), "1 / auto / -1");
      }) : null,
      piles[i].map((c, n) => place(brick(c, spec, base.length + n), row(base.length + n + 1), i + 1)))),
    line === null ? null : place(el("p", { className: "minimum" }, el("span", {}, `Minimum ${line}`)), row(line) - 1, "1 / auto / -1"));

  const others = pile(courses.filter((c) => !SPECS.some((s) => c[s])), null);
  $("stacks").replaceChildren(pair, el("div", { className: "other" },
    el("div", { className: "stack-head none" }, el("h3", { id: "stack-none" }, "Neither"), el("p", {}, "Counts overall only")),
    el("ul", { className: "none", "aria-labelledby": "stack-none" }, others.map((c, n) => brick(c, null, n)))));
  lastBricks = bricks;
}

function renderLive(courses, totals) {
  const { max } = courseLimits(data);
  const { state: mood, title, detail } = verdict(data, courses);
  const room = max - totals.planned;
  const text = mood === "risk" ? `${title}. ${detail}`
    : room > 0 ? `Room for ${countWord(room).toLowerCase()} more ${room === 1 ? "course" : "courses"}.`
    : "Your plan is full.";
  $("live").replaceChildren(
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
  const free = freeStretches(term, start, end).map(({ from, days }) =>
    place(el("li", { className: "free" }, days % 7 === 0 ? `${countWord(days / 7)} free week${days === 7 ? "" : "s"}` : `${days} free days`),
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
  const line = jobDay >= 0 && jobDay < total
    ? place(el("div", { className: jobDay > total * 0.8 ? "job-line flip" : "job-line", "aria-hidden": "true" },
      el("span", {}, "Job", el("span", { className: "more" }, ` starts ${dayMonth.format(job)}`))), { at: percent(jobDay) })
    : null;
  $("timeline").replaceChildren(el("div", { className: "cal" },
    el("div", { className: "cal-in" }, weeks, line, el("ul", {}, slots, free))));

  const active = term.filter((c) => c.status !== "drop");
  const late = active.filter((c) => endsAfter(c, job));
  const clashes = overlapGroups(term).filter((g) => g.filter((c) => c.status === "keep" || c.status === "done").length > 1);
  const shared = overlapGroups(term).filter((g) => g.length > 1);
  const note = job
    ? late.length ? `${countWord(late.length)} course${late.length === 1 ? " ends" : "s end"} after your job starts.` : "Every course ends before your job starts."
    : clashes.length ? `${joinNames(clashes[0].map((c) => c.name))} overlap, and you plan to take both.`
    : shared.length ? `${countWord(shared.length)} ${shared.length === 1 ? "group" : "groups"} of courses share the same dates.`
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
    options: [["all", "All"], ...SPECS.map((s) => [s, data.specialisations[s].name]), ["neither", "Neither"]],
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
