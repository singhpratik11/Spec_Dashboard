import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as logic from "./logic.js";

const data = JSON.parse(readFileSync(new URL("./courses.json", import.meta.url), "utf8"));
const withChoices = (choices) => logic.applyChoices(data.courses, choices);
const totalsFor = (choices) => logic.computeTotals(withChoices(choices));
const names = (list) => list.map((c) => c.name);

const ACF = "advanced-corporate-finance";
const PRICING = "pricing-revenue-optimisation";
const FINTECH = "fintech-and-future-of-finance";
const PROJECT = "project-management";

test("courses.json is valid, with 20 courses and my course rules", () => {
  assert.deepEqual(logic.validateData(data), []);
  assert.equal(data.courses.length, 20);
  assert.equal(data.requiredTotal, 15);
  assert.equal(data.maxTotal, 18);
  assert.equal(data.specialisations.OPS.required, 6);
  assert.equal(data.specialisations.FIN.required, 6);
});

test("starting values", () => {
  const t = totalsFor({});
  assert.equal(t.done, 14);
  assert.equal(t.planned, 16);
  assert.equal(t.specs.OPS.done, 6);
  assert.equal(t.specs.FIN.done, 6);
  assert.equal(t.specs.OPS.planned, 7);
  assert.equal(t.specs.FIN.planned, 7);
  assert.deepEqual(names(t.specs.OPS.mandatoryLeft), []);
  assert.deepEqual(names(t.specs.FIN.mandatoryLeft), ["Advanced Corporate Finance"]);
  assert.deepEqual(logic.mandatoryWarnings(withChoices({})), []);
});

test("with the Term 1 AI course counted separately, the listed courses need 14 to 17", () => {
  const { min, max } = logic.courseLimits(data);
  assert.deepEqual([min, max], [14, 17]);
  assert.equal(totalsFor({}).done, min);
  assert.equal(totalsFor({ [FINTECH]: "keep" }).planned, max);
  assert.equal(totalsFor({ [FINTECH]: "keep", [PROJECT]: "keep" }).planned, max + 1);
});

test("both specialisations still reach 6 if AI in Business counts in only one", () => {
  const t = totalsFor({});
  for (const spec of logic.SPECS) {
    assert.ok(t.specs[spec].planned - 1 >= data.specialisations[spec].required);
  }
});

test("headline is generated from the data", () => {
  assert.equal(
    logic.headline(totalsFor({}), data.specialisations),
    "Operations has no mandatory courses left. Finance needs Advanced Corporate Finance."
  );
});

test("AI in Business counts once overall and once in each specialisation", () => {
  const ai = data.courses.filter((c) => c.name.startsWith("AI in Business"));
  assert.deepEqual(logic.countsTwice(data.courses), ai);
  const t = logic.computeTotals(ai);
  assert.deepEqual([t.done, t.specs.OPS.done, t.specs.FIN.done], [1, 1, 1]);
});

test("dropping Pricing leaves OPS and FIN unchanged", () => {
  const kept = totalsFor({ [PRICING]: "keep" });
  const dropped = totalsFor({ [PRICING]: "drop" });
  assert.equal(kept.planned, 17);
  assert.equal(dropped.planned, 16);
  assert.deepEqual(dropped.specs, kept.specs);
  assert.deepEqual(logic.mandatoryWarnings(withChoices({ [PRICING]: "drop" })), []);
});

test("dropping Advanced Corporate Finance warns about Finance only", () => {
  const choices = { [ACF]: "drop" };
  const t = totalsFor(choices);
  assert.equal(t.planned, 15);
  assert.equal(t.specs.FIN.planned, 6);
  assert.equal(t.specs.OPS.planned, 7);
  assert.deepEqual(logic.mandatoryWarnings(withChoices(choices)), [
    { spec: "FIN", course: "Advanced Corporate Finance", status: "drop" },
  ]);
});

test("adding Fintech takes Finance to 8", () => {
  const t = totalsFor({ [FINTECH]: "keep" });
  assert.deepEqual([t.planned, t.specs.OPS.planned, t.specs.FIN.planned], [17, 7, 8]);
});

test("adding Project Management takes Operations to 8", () => {
  const t = totalsFor({ [PROJECT]: "keep" });
  assert.deepEqual([t.planned, t.specs.OPS.planned, t.specs.FIN.planned], [17, 8, 7]);
});

test("choices never change done courses, and bad saved values are ignored", () => {
  assert.deepEqual(totalsFor({ valuation: "drop", [ACF]: "nonsense", ghost: "keep" }), totalsFor({}));
});

test("dates are local, so the day never shifts", () => {
  const d = logic.parseLocalDate("2027-01-04");
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2027, 0, 4, 0]);
  assert.equal(logic.parseLocalDate("2027-02-30"), null);
  assert.equal(logic.parseLocalDate(""), null);
  assert.equal(logic.daysBetween(d, logic.parseLocalDate("2027-03-21")), 76);
});

test("job start marks only courses ending after that date", () => {
  const late = (text) =>
    names(data.courses.filter((c) => logic.endsAfter(c, logic.parseLocalDate(text))));
  assert.deepEqual(late("2027-03-07"), ["Project Management"]);
  assert.equal(late("2027-03-06").length, 3);
  assert.deepEqual(late(""), []);
});

test("overlapping courses are grouped", () => {
  const term6 = data.courses.filter((c) => c.term === data.planner.term);
  assert.deepEqual(logic.overlapGroups(term6).map((g) => g.length), [2, 1, 2, 1]);
});

test("search and filters", () => {
  const count = (f) => logic.filterCourses(data.courses, f).length;
  assert.equal(count({}), 20);
  assert.equal(count({ spec: "OPS" }), 8);
  assert.equal(count({ spec: "FIN" }), 8);
  assert.equal(count({ spec: "neither" }), 5);
  assert.equal(count({ term: "6" }), 6);
  assert.equal(count({ spec: "FIN", term: "5" }), 3);
  assert.equal(count({ query: " prabhala " }), 1);
});

test("the verdict follows the plan", () => {
  const say = (choices) => logic.verdict(data, withChoices(choices));
  assert.deepEqual(say({}), {
    state: "going",
    title: "One course to go",
    detail: "Operations has no mandatory courses left. Finance needs Advanced Corporate Finance.",
  });
  assert.equal(say({ [ACF]: "drop" }).title, "Finance is at risk");
  assert.equal(say({ [ACF]: "drop" }).detail, "Advanced Corporate Finance is mandatory and dropped.");
  assert.equal(say({ [ACF]: "undecided" }).state, "risk");
  assert.equal(say({ [FINTECH]: "keep" }).state, "going");
  assert.equal(say({ [FINTECH]: "keep", [PROJECT]: "keep" }).title, "One course too many");
  const finished = data.courses.map((c) => (c.name === "Advanced Corporate Finance" ? { ...c, status: "done" } : c));
  assert.equal(logic.verdict(data, finished).state, "done");
});

test("the three free weeks in February are found", () => {
  const term6 = data.courses.filter((c) => c.term === data.planner.term);
  assert.deepEqual(logic.freeStretches(term6, data.planner.start, data.planner.end), [{ from: 28, days: 21 }]);
});
