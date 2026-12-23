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
  $("verdict").closest(".hero").className = `tile hero ${mood}`;
  if ($("verdict").textContent !== title) {
    const changed = $("verdict").textContent !== "";
    $("verdict").textContent = title;
    if (changed) {
      $("verdict").classList.remove("swap");
      void $("verdict").offsetWidth; // Restarts the animation.
      $("verdict").classList.add("swap");
    }
  }
  if ($("detail").textContent !== detail) $("detail").textContent = detail;

  const { min, max } = courseLimits(data);
  const count = Math.max(max, totals.planned);
  const rank = (c) => (isBoth(c) ? 1 : c.OPS ? 0 : c.FIN ? 2 : 3);
  const sorted = (status) => courses.filter((c) => c.status === status).sort((a, b) => rank(a) - rank(b));
  const filled = [...sorted("done"), ...sorted("keep")];
  const cells = Array.from({ length: count }, (_, i) => {
    const c = filled[i];
    if (!c) return el("span", { className: "cell open" });
    if (i >= max) return el("span", { className: "cell over", title: c.name });
    const tone = isBoth(c) && c.status === "done" ? "both" : colour(c);
    return el("span", { className: `cell ${tone} ${c.status}`, title: c.name });
  });
  const strip = el("div", { className: "cells", "aria-hidden": "true" }, cells);
  const needed = el("span", {}, `Minimum ${min}`);
  const spare = el("span", {}, `Maximum ${max}`);
  needed.style.gridColumn = `span ${min}`;
  spare.style.gridColumn = `span ${count - min}`;
  const scale = el("div", { className: "scale", "aria-hidden": "true" }, needed, spare);
  for (const node of [strip, scale]) node.style.setProperty("--n", count);

  const separate = data.countedSeparately;
  const credits = data.creditsPerCourse;
  $("tally").replaceChildren(
    el("p", { className: "tally-text" },
      el("span", {}, el("b", {}, `${totals.done} of ${min}`), " courses done"),
      el("span", {}, el("b", {}, String(totals.planned)), ` planned, ${totals.planned * credits} credits`)),
    strip, scale,
    el("ul", { className: "keys", "aria-hidden": "true" },
      SPECS.map((s) => el("li", { className: s.toLowerCase() }, el("i"), specName(s))),
      el("li", { className: "none" }, el("i"), "Neither"),
      el("li", {}, el("i", { className: "keep" }), "Planned")),
    separate.courses ? el("p", { className: "fine" },
      `Your ${separate.name} is done and not shown. With it, the limits are ${data.requiredTotal} and ${data.maxTotal}.`) : "");
}

function renderSpecs(totals) {
  $("specs").replaceChildren(...SPECS.map((spec) => {
    const t = totals.specs[spec];
    const { name, required } = data.specialisations[spec];
    const missing = t.mandatoryMissing.length > 0;
    const risk = missing || (required !== null && t.planned < required);
    const length = Math.max(required ?? 0, t.planned);
    const left = joinNames(t.mandatoryLeft.map((c) => c.name));
    return el("section", { className: `tile spec ${spec.toLowerCase()}`, "aria-labelledby": `spec-${spec}` },
      el("div", { className: "spec-head" },
        el("h2", { id: `spec-${spec}` }, name),
        el("span", { className: risk ? "pill risk" : "pill" }, risk ? "At risk" : "On track")),
      el("p", { className: "spec-figure" }, el("b", {}, String(t.done)), "done"),
      el("div", { className: "steps", "aria-hidden": "true" }, Array.from({ length }, (_, i) =>
        el("i", { className: `${i < t.done ? "done" : i < t.planned ? "keep" : ""} ${i + 1 === required && length > required ? "edge" : ""}` }))),
      el("p", {}, `${t.planned} planned. `, required === null ? "Requirement not confirmed." : `Minimum ${required}.`),
      el("p", { className: missing ? "left risk" : "left" }, left ? `Mandatory left: ${left}` : "No mandatory courses left"));
  }));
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

function renderMap(courses, totals) {
  const terms = [...new Set(courses.map((c) => c.term))].sort((a, b) => a - b);
  const block = (c, spec) => el("li", { className: `block ${c.status}${spec && c[spec] === "mandatory" && c.status === "drop" ? " broken" : ""}` },
    el("span", {}, c.name),
    el("small", {}, spec && c[spec] === "mandatory" ? el("b", {}, "Mandatory") : null,
      c.status === "done" ? el("span", { className: "in-term" }, `Term ${c.term}`) : STATE[c.status],
      c.status === "done" ? el("span", { className: "sr" }, ", done") : null));
  const band = (title, tone, note, own, spec) => el("section", { className: `band ${tone}` },
    el("div", { className: "band-name" }, el("h3", {}, title), el("p", {}, note)),
    el("div", { className: "band-terms" }, terms.map((term) =>
      el("ul", { "aria-label": `${title}, Term ${term}` }, own.filter((c) => c.term === term).map((c) => block(c, spec))))));

  const only = (spec) => courses.filter((c) => c[spec] && !isBoth(c));
  const count = (spec) => `${totals.specs[spec].done} done, ${totals.specs[spec].planned} planned`;
  const bridges = countsTwice(courses).map((c) => el("div", { className: "bridge-wrap" },
    el("div", { className: "bridge" }, el("p", {}, c.name),
      el("p", {}, `${c.OPS === "mandatory" && c.FIN === "mandatory" ? "Mandatory in both" : "Counts in both"}, ${STATE[c.status].toLowerCase()}`)),
    el("p", { className: "fine" }, "Counts once overall and once in each specialisation. Double counting still needs confirming.")));

  $("map").replaceChildren(
    el("div", { className: "terms", "aria-hidden": "true" }, terms.map((t) => el("span", {}, `Term ${t}`))),
    band(specName("OPS"), "ops", count("OPS"), only("OPS"), "OPS"),
    ...bridges,
    band(specName("FIN"), "fin", count("FIN"), only("FIN"), "FIN"),
    band("Neither", "none", "Counts overall only", courses.filter((c) => !SPECS.some((s) => c[s]))));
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
  renderSpecs(totals);
  renderLive(courses, totals);
  renderMap(courses, totals);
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
