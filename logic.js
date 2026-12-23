// Pure functions only: no DOM, no storage, no network.

/** The two specialisations being taken. */
export const SPECS = ["OPS", "FIN"];
/** The rest are only tracked: they never change the verdict. */
export const TRACKED = ["ECOM", "ENT", "MKT", "LSTR"];
const ALL_SPECS = [...SPECS, ...TRACKED];
export const STATUSES = ["done", "keep", "undecided", "drop"];
export const CHOICES = ["keep", "undecided", "drop"];

const isPlanned = (c) => c.status === "done" || c.status === "keep";

/** Returns a list of readable problems with courses.json. Empty means valid. */
export function validateData(data) {
  if (!data || !Array.isArray(data.courses)) return ['"courses" list is missing'];
  const problems = [];
  if (!Number.isInteger(data.requiredTotal) || data.requiredTotal < 1) {
    problems.push('"requiredTotal" must be a whole number');
  }
  if (!Number.isInteger(data.maxTotal) || data.maxTotal < data.requiredTotal) {
    problems.push('"maxTotal" must be a whole number, at least "requiredTotal"');
  }
  for (const w of data.waw ?? []) {
    if (!w.name || !parseLocalDate(w.start) || !parseLocalDate(w.end)) problems.push(`WAW course ${w.name || ""} needs a name and dates`);
  }
  for (const spec of ALL_SPECS) {
    const entry = data.specialisations?.[spec];
    if (!entry?.name) problems.push(`Specialisation ${spec} is missing`);
    else if (entry.required !== null && !Number.isInteger(entry.required)) {
      problems.push(`${spec} "required" must be null or a whole number`);
    }
  }
  const { term, start, end, minElectives = null } = data.planner ?? {};
  if (minElectives !== null && !Number.isInteger(minElectives)) problems.push('"minElectives" must be null or a whole number');
  if (!Number.isInteger(term) || !parseLocalDate(start) || !parseLocalDate(end)) {
    problems.push('"planner" needs a term, start and end');
  }
  for (const c of data.skipped ?? []) {
    if (!c.name || !Number.isInteger(c.term) || !ALL_SPECS.some((s) => ["counts", "mandatory"].includes(c[s]))) {
      problems.push(`Skipped course ${c.name || ""} needs a name, a term and a specialisation`);
    }
    if (data.courses.some((own) => own.name === c.name)) problems.push(`${c.name} is both listed and skipped`);
  }
  const ids = new Set();
  for (const c of data.courses) {
    const label = c.name || c.id || "A course";
    if (!c.id || !c.name) problems.push(`${label} needs an id and a name`);
    if (ids.has(c.id)) problems.push(`Course id "${c.id}" is used twice`);
    ids.add(c.id);
    if (!STATUSES.includes(c.status)) problems.push(`${label} has an unknown status`);
    if (c.compulsory && ALL_SPECS.some((s) => c[s])) problems.push(`${label} is compulsory, so it cannot count towards a specialisation`);
    for (const spec of ALL_SPECS) {
      if (![null, "counts", "mandatory"].includes(c[spec] ?? null)) {
        problems.push(`${label} has an unknown ${spec} value`);
      }
    }
    if (c.term === term && (!parseLocalDate(c.start) || !parseLocalDate(c.end))) {
      problems.push(`${label} needs start and end dates`);
    }
  }
  return problems;
}

export const courseLimits = (data) => ({ min: data.requiredTotal, max: data.maxTotal });

/** Applies planner choices. Done courses never change. */
export function applyChoices(courses, choices = {}) {
  return courses.map((c) => {
    const choice = Object.hasOwn(choices, c.id) ? choices[c.id] : null;
    return c.status !== "done" && CHOICES.includes(choice) ? { ...c, status: choice } : c;
  });
}

/** Every number shown on the page comes from here. */
export function computeTotals(courses) {
  const totals = {
    done: courses.filter((c) => c.status === "done").length,
    planned: courses.filter(isPlanned).length,
    specs: {},
  };
  for (const spec of ALL_SPECS) {
    const own = courses.filter((c) => c[spec]);
    const mandatory = own.filter((c) => c[spec] === "mandatory");
    totals.specs[spec] = {
      done: own.filter((c) => c.status === "done").length,
      planned: own.filter(isPlanned).length,
      mandatoryLeft: mandatory.filter((c) => c.status !== "done"),
      mandatoryMissing: mandatory.filter((c) => !isPlanned(c)),
    };
  }
  return totals;
}

/** Mandatory courses the plan leaves out, with the specialisation each one breaks. */
export function mandatoryWarnings(courses) {
  return SPECS.flatMap((spec) =>
    courses
      .filter((c) => c[spec] === "mandatory" && !isPlanned(c))
      .map((c) => ({ spec, course: c.name, status: c.status }))
  );
}

export function joinNames(names) {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function headline(totals, specialisations) {
  return SPECS.map((spec) => {
    const { mandatoryLeft, done } = totals.specs[spec];
    const { name, required } = specialisations[spec];
    const needs = mandatoryLeft.map((c) => c.name);
    const more = (required ?? 0) - done - needs.length;
    if (more > 0) needs.push(`${countWord(more).toLowerCase()} more ${courseWord(more)}`);
    return needs.length ? `${name} needs ${joinNames(needs)}.` : `${name} is complete.`;
  }).join(" ");
}

/** "YYYY-MM-DD" to local midnight. new Date(string) would read it as UTC. */
export function parseLocalDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? "");
  if (!match) return null;
  const [y, m, d] = match.slice(1).map(Number);
  const date = new Date(y, m - 1, d);
  const real = date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  return real && y >= 2000 ? date : null;
}

/** Whole days from a to b. Rounding absorbs daylight-saving hours. */
export const daysBetween = (a, b) => Math.round((b - a) / 86400000);

export function endsAfter(course, date) {
  return Boolean(date && course.end && parseLocalDate(course.end) > date);
}

/** Groups courses whose dates touch, in date order. A group of one has no overlap. */
export function overlapGroups(courses) {
  const sorted = [...courses].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const groups = [];
  let latestEnd = "";
  for (const c of sorted) {
    if (groups.length && c.start <= latestEnd) groups.at(-1).push(c);
    else groups.push([c]);
    if (c.end > latestEnd) latestEnd = c.end;
  }
  return groups;
}

export function filterCourses(courses, { query = "", spec = "all", term = "all" } = {}) {
  const q = query.trim().toLowerCase();
  return courses.filter((c) => {
    if (term !== "all" && c.term !== Number(term)) return false;
    if (spec === "neither" && SPECS.some((s) => c[s])) return false;
    if (ALL_SPECS.includes(spec) && !c[spec]) return false;
    return !q || `${c.name} ${c.professor}`.toLowerCase().includes(q);
  });
}

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
export const countWord = (n) => COUNT_WORDS[n] ?? String(n);
const courseWord = (n) => (n === 1 ? "course" : "courses");
const uniqueCourses = (totals, key) =>
  [...new Map(SPECS.flatMap((s) => totals.specs[s][key]).map((c) => [c.id, c])).values()];

/** The page's one answer: where the degree stands under the current plan. */
export function verdict(data, courses) {
  const totals = computeTotals(courses);
  const { min, max } = courseLimits(data);
  const name = (spec) => data.specialisations[spec].name;
  const required = (spec) => data.specialisations[spec].required ?? 0;

  const missing = uniqueCourses(totals, "mandatoryMissing");
  if (missing.length) {
    const broken = SPECS.filter((s) => totals.specs[s].mandatoryMissing.length);
    const reasons = missing.map((c) => `${c.name} is mandatory and ${c.status === "drop" ? "dropped" : "undecided"}.`);
    return {
      state: "risk",
      title: broken.length > 1 ? "Both are at risk" : `${name(broken[0])} is at risk`,
      detail: reasons.join(" "),
    };
  }
  const thin = SPECS.filter((s) => totals.specs[s].planned < required(s));
  if (thin.length) {
    return {
      state: "risk",
      title: thin.length > 1 ? "Both are short" : `${name(thin[0])} is short`,
      detail: thin.map((s) => `${name(s)} has ${totals.specs[s].planned} of ${required(s)} courses.`).join(" "),
    };
  }
  if (totals.planned < min) {
    const n = min - totals.planned;
    return { state: "risk", title: `${countWord(n)} ${courseWord(n)} short`, detail: `This plan has ${totals.planned} courses. You need at least ${min}.` };
  }
  if (totals.planned > max) {
    const n = totals.planned - max;
    return { state: "risk", title: `${countWord(n)} ${courseWord(n)} too many`, detail: `This plan has ${totals.planned} courses. The maximum is ${max}.` };
  }
  const needed = SPECS.map((s) => Math.max(0, required(s) - totals.specs[s].done, totals.specs[s].mandatoryLeft.length));
  const toGo = Math.max(0, min - totals.done, needed.reduce((a, b) => a + b, 0));
  return {
    state: toGo ? "going" : "done",
    title: toGo ? `${countWord(toGo)} ${courseWord(toGo)} to go` : "Everything is done",
    detail: headline(totals, data.specialisations),
  };
}

/** Stretches of a week or more with no course, as day offsets from the start of the term. */
export function freeStretches(courses, start, end) {
  const first = parseLocalDate(start);
  const total = daysBetween(first, parseLocalDate(end)) + 1;
  const stretches = [];
  let cursor = 0;
  for (const group of overlapGroups(courses)) {
    const from = Math.min(...group.map((c) => daysBetween(first, parseLocalDate(c.start))));
    const to = Math.max(...group.map((c) => daysBetween(first, parseLocalDate(c.end)) + 1));
    if (from - cursor >= 7) stretches.push({ from: cursor, days: from - cursor });
    cursor = Math.max(cursor, to);
  }
  if (total - cursor >= 7) stretches.push({ from: cursor, days: total - cursor });
  return stretches;
}

/** Electives that ran for a specialisation but were never taken. They never affect a total. */
export const skippedIn = (data, spec) => (data.skipped ?? []).filter((c) => c[spec]);

/** Where a specialisation stands under the current plan, including mandatory courses never taken. */
export function standing(data, totals, spec) {
  const { required } = data.specialisations[spec];
  const mandatoryNotTaken = skippedIn(data, spec).filter((c) => c[spec] === "mandatory");
  const { done, planned, mandatoryMissing } = totals.specs[spec];
  const missing = [...mandatoryMissing, ...mandatoryNotTaken].map((c) => c.name);
  return { done, planned, required, missing, complete: planned >= (required ?? 0) && missing.length === 0 };
}

/** The planner term's own minimum. Null when it is met or not set. */
export function termShortfall(data, courses) {
  const { term, minElectives } = data.planner;
  if (!minElectives) return null;
  const counted = (c) => c.term === term && !c.compulsory;
  const kept = courses.filter((c) => counted(c) && isPlanned(c)).length;
  if (kept >= minElectives) return null;
  const elsewhere = courses.filter((c) => !counted(c) && isPlanned(c)).length;
  const total = elsewhere + minElectives;
  return { kept, min: minElectives, total, max: data.maxTotal, conflict: total > data.maxTotal };
}

/** A job date before the term starts is almost always a wrong year. Returns the same day in the right year. */
export function correctedJobDate(text, termStart) {
  if (!parseLocalDate(text) || text >= termStart) return null;
  const year = Number(termStart.slice(0, 4));
  return [year, year + 1].map((y) => `${y}${text.slice(4)}`).find((d) => parseLocalDate(d) && d >= termStart) ?? termStart;
}
