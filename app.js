import {
  SPECS, CHOICES, validateData, applyChoices, computeTotals, mandatoryWarnings, headline,
  countsTwice, courseLimits, parseLocalDate, daysBetween, endsAfter, overlapGroups, filterCourses, joinNames,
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

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const formatDate = (text) => dayMonth.format(parseLocalDate(text));
const formatRange = (start, end) => `${formatDate(start)} to ${formatDate(end)}`;
const colour = (course) => (SPECS.find((s) => course[s]) ?? "none").toLowerCase();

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

function specTags(course) {
  const tags = SPECS.filter((s) => course[s]).map((s) =>
    el("span", { className: `tag ${s.toLowerCase()}` },
      `${data.specialisations[s].name}${course[s] === "mandatory" ? ", mandatory" : ""}`));
  return tags.length ? tags : [el("span", { className: "muted" }, "Neither specialisation")];
}

function requirementText(spec, done, planned) {
  const { required } = data.specialisations[spec];
  if (required === null) return "Requirement not confirmed";
  return done >= required ? `Minimum ${required}, met`
    : planned >= required ? `Minimum ${required}, plan meets it` : `Minimum ${required}, plan is ${required - planned} short`;
}

function renderSummary(courses, totals) {
  const { min: required, max } = courseLimits(data);
  const separate = data.countedSeparately;
  const credits = data.creditsPerCourse;
  const gap = totals.planned - required;
  const versus = gap === 0 ? "exactly what you need" : gap > 0 ? `${gap} more than needed, maximum ${max}` : `${-gap} short`;

  const slots = Array.from({ length: Math.max(required, totals.planned) }, (_, i) =>
    el("span", {
      className: ["slot", i < totals.done ? "done" : i < totals.planned ? "keep" : "",
        i === required ? "extra-first" : ""].join(" "),
    }));

  $("overall").replaceChildren(
    el("p", { className: "overall-text" },
      el("strong", {}, `${totals.done} of ${required} courses done`),
      el("span", {}, `${totals.planned} planned, ${versus}`),
      el("span", { className: "muted" }, `${totals.done * credits} credits done, ${totals.planned * credits} planned`)),
    separate.courses ? el("p", { className: "muted small" },
      `Not counted here: ${separate.name}, done. With it, the overall minimum is ${data.requiredTotal} and the maximum ${data.maxTotal}.`) : "",
    el("div", { className: "slots", "aria-hidden": "true" }, slots));

  const figure = (n, word) => el("span", { className: "figure" }, el("b", {}, String(n)), word);
  const specStats = SPECS.map((spec) => {
    const t = totals.specs[spec];
    const missing = t.mandatoryMissing.length;
    const short = data.specialisations[spec].required !== null && t.planned < data.specialisations[spec].required;
    const text = missing ? "Not on track: mandatory course missing"
      : short ? "Not on track: too few courses"
      : t.mandatoryLeft.length ? "On track if you finish your plan" : "On track, mandatory courses done";
    return el("div", { className: `stat half ${spec.toLowerCase()}` },
      el("h3", {}, data.specialisations[spec].name),
      el("p", { className: "figures" }, figure(t.done, "done"), figure(t.planned, "planned")),
      el("p", { className: missing || short ? "state bad" : "state" }, text),
      el("p", { className: "muted small" }, requirementText(spec, t.done, t.planned)));
  });

  const unique = (key) => [...new Set(SPECS.flatMap((s) => totals.specs[s][key].map((c) => c.id)))].length;
  $("summary-grid").replaceChildren(...specStats,
    el("div", { className: "stat" },
      el("h3", {}, "Mandatory left"),
      el("p", { className: "figures" }, figure(unique("mandatoryLeft"), "now"), figure(unique("mandatoryMissing"), "after plan")),
      SPECS.map((s) => {
        const names = totals.specs[s].mandatoryLeft.map((c) => c.name);
        return el("p", { className: "small" }, `${data.specialisations[s].name}: ${joinNames(names) || "none"}`);
      })));
}

function renderSpecs(courses, totals) {
  const twice = countsTwice(courses).map((c) => c.name);
  $("specs").replaceChildren(...SPECS.map((spec) => {
    const own = courses.filter((c) => c[spec] && c.status !== "drop");
    const dropped = courses.filter((c) => c[spec] && c.status === "drop").map((c) => c.name);
    const t = totals.specs[spec];
    const id = `spec-${spec}`;
    return el("section", { className: spec.toLowerCase(), "aria-labelledby": id },
      el("h2", { id }, data.specialisations[spec].name),
      el("p", { className: "sub" }, `${t.done} done, ${t.planned} planned`),
      el("ul", { className: "blocks" }, own.map((c) =>
        el("li", { className: `block ${c.status}` },
          el("span", { className: "name" }, c.name),
          el("span", { className: "meta" },
            c[spec] === "mandatory" ? el("span", { className: "must" }, "Mandatory") : null,
            `${STATE[c.status]}, Term ${c.term}`)))),
      dropped.length ? el("p", { className: "note" }, `Dropped: ${joinNames(dropped)}.`) : null);
  }), twice.length ? el("p", { className: "note" },
    `${joinNames(twice)} counts once in the overall total and once in each specialisation. Double counting still needs confirming.`) : "");
}

function renderLiveTotals(courses, totals) {
  const base = computeTotals(data.courses);
  const { min, max } = courseLimits(data);
  const cell = (name, value, change, suffix, className = "") =>
    el("div", { className }, el("dt", {}, name),
      el("dd", {}, String(value), suffix ? el("small", {}, ` ${suffix}`) : null,
        el("small", { className: "delta" }, change ? `${change > 0 ? "+" : "−"}${Math.abs(change)} vs plan` : "")));
  const missing = (t) => new Set(SPECS.flatMap((s) => t.specs[s].mandatoryMissing.map((c) => c.id))).size;

  $("live-totals").replaceChildren(
    cell("Planned", totals.planned, totals.planned - base.planned, `of ${min} to ${max}`),
    ...SPECS.map((s) => cell(data.specialisations[s].name, totals.specs[s].planned,
      totals.specs[s].planned - base.specs[s].planned, "", s.toLowerCase())),
    cell("Mandatory missing", missing(totals), missing(totals) - missing(base)));

  const messages = mandatoryWarnings(courses).map(({ spec, course, status }) => {
    const name = data.specialisations[spec].name;
    return status === "drop"
      ? `Dropping ${course} breaks ${name}. It is mandatory.`
      : `${course} is undecided. ${name} needs it because it is mandatory.`;
  });
  const short = min - totals.planned;
  if (short > 0) messages.push(`This plan is ${plural(short, "course")} short of the minimum, ${min}.`);
  if (totals.planned > max) messages.push(`This plan is ${plural(totals.planned - max, "course")} over the maximum, ${max}.`);
  const text = messages.join("|");
  if ($("warnings").dataset.text !== text) {
    $("warnings").dataset.text = text;
    $("warnings").replaceChildren(...messages.map((m) => el("p", { className: "warning" }, m)));
  }
}

/** Built once per reset, so keyboard focus survives every choice. */
function renderPlanner() {
  $("planner").replaceChildren(...inTerm(current()).map((c) =>
    el("div", { className: "row" },
      el("div", {},
        el("h3", {}, c.name),
        el("p", { className: "muted small" }, `${c.professor}, ${formatRange(c.start, c.end)}`),
        el("p", { className: "tags" }, specTags(c))),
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
  announceTotals();
}

function announceTotals(prefix = "") {
  const t = computeTotals(current());
  $("announce").textContent = `${prefix}Planned ${t.planned}. ` +
    SPECS.map((s) => `${data.specialisations[s].name} ${t.specs[s].planned}.`).join(" ");
}

function renderTimeline(courses) {
  const start = parseLocalDate(data.planner.start);
  const end = parseLocalDate(data.planner.end);
  const total = daysBetween(start, end) + 1;
  const percent = (days) => `${(days / total) * 100}%`;
  const job = parseLocalDate(state.jobStart);
  const jobDay = job ? daysBetween(start, job) : -1;
  const term = inTerm(courses);

  const ticks = [start];
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) ticks.push(d);
  const axis = el("div", { className: "axis", "aria-hidden": "true" }, ticks.map((d) => {
    const tick = el("span", {}, dayMonth.format(d));
    tick.style.left = percent(daysBetween(start, d));
    return tick;
  }));

  const lane = (c) => {
    const from = daysBetween(start, parseLocalDate(c.start));
    const bar = el("span", { className: `bar ${c.status}` });
    bar.style.left = percent(from);
    bar.style.width = percent(daysBetween(parseLocalDate(c.start), parseLocalDate(c.end)) + 1);
    const track = el("div", { className: "track", "aria-hidden": "true" }, bar);
    if (jobDay >= 0 && jobDay < total) {
      const line = el("span", { className: "job-line" });
      line.style.left = percent(jobDay);
      track.append(line);
    }
    return el("li", { className: `lane ${colour(c)} ${c.status}` },
      el("div", { className: "lane-text" },
        el("span", { className: "name" }, c.name),
        el("span", { className: "muted small" }, `${formatRange(c.start, c.end)}, ${STATE[c.status].toLowerCase()}`),
        endsAfter(c, job) ? el("span", { className: "late" }, "Ends after job start") : null),
      track);
  };

  $("timeline").replaceChildren(axis, ...overlapGroups(term).map((group) => {
    const overlap = group.length > 1;
    const clash = group.filter((c) => c.status === "keep" || c.status === "done").length > 1;
    return el("div", { className: overlap ? "group overlap" : "group" },
      overlap ? el("p", { className: clash ? "overlap-label clash" : "overlap-label" },
        clash ? "Overlapping dates, more than one planned" : `Overlapping dates: ${group.length} courses`) : null,
      el("ul", {}, group.map(lane)));
  }));

  const late = term.filter((c) => endsAfter(c, job));
  const active = late.filter((c) => c.status !== "drop").length;
  $("job-note").textContent = !job ? ""
    : late.length === 0 ? "Every course ends by this date."
    : `${plural(late.length, "course")} end${late.length === 1 ? "s" : ""} after this date` +
      (active < late.length ? `, ${late.length - active} already dropped.` : ".");
  $("job-clear").hidden = !$("job-start").value;
}

function renderList(courses) {
  const found = filterCourses(courses, state);
  $("count").textContent = `Showing ${found.length} of ${courses.length} courses`;
  $("list").replaceChildren(...(found.length ? found.map((c) =>
    el("li", { className: "item" },
      el("div", {}, el("h3", {}, c.name), el("p", { className: "muted small" }, c.professor)),
      el("span", { className: "facts" }, `Term ${c.term}`),
      el("div", { className: "tags" }, specTags(c)),
      el("span", { className: "facts status" }, STATE[c.status])))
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
  $("headline").textContent = headline(totals, data.specialisations);
  renderSummary(courses, totals);
  renderSpecs(courses, totals);
  renderLiveTotals(courses, totals);
  renderTimeline(courses);
  renderList(courses);
}

function start() {
  $("planner-title").textContent = `Term ${data.planner.term} planner`;
  $("timeline-title").textContent = `Term ${data.planner.term} timeline`;
  $("job-start").value = state.jobStart;

  $("reset").addEventListener("click", () => {
    state.choices = {};
    save();
    renderPlanner();
    render();
    announceTotals("Back to your plan. ");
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
  $("main").hidden = false;
}

function fail(message) {
  $("headline").classList.add("error");
  $("headline").textContent = message;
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
