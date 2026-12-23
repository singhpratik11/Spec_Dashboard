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
const NPSD = "new-product-and-service-development";

test("courses.json is valid, with 20 courses and my course rules", () => {
  assert.deepEqual(logic.validateData(data), []);
  assert.equal(data.courses.length, 20);
  assert.equal(data.requiredTotal, 15);
  assert.equal(data.maxTotal, 18);
  assert.equal(data.specialisations.OPS.required, 6);
  assert.equal(data.specialisations.FIN.required, 6);
});

test("starting values: AI in Business counts overall, never towards a specialisation", () => {
  const t = totalsFor({});
  assert.deepEqual([t.done, t.planned], [14, 16]);
  for (const spec of logic.SPECS) assert.deepEqual([t.specs[spec].done, t.specs[spec].planned], [5, 6]);
  assert.deepEqual(names(t.specs.OPS.mandatoryLeft), []);
  assert.deepEqual(names(t.specs.FIN.mandatoryLeft), ["Advanced Corporate Finance"]);
  assert.deepEqual(logic.mandatoryWarnings(withChoices({})), []);
  const ai = data.courses.filter((c) => c.compulsory);
  assert.deepEqual(names(ai), ["AI in Business: From Models to Agents"]);
  assert.ok([...logic.SPECS, ...logic.TRACKED].every((s) => !ai[0][s]));
});

test("the overall limits are 15 to 18", () => {
  assert.deepEqual(logic.courseLimits(data), { min: 15, max: 18 });
  assert.equal(totalsFor({ [FINTECH]: "keep", [PROJECT]: "keep" }).planned, 18);
});

test("E-Commerce has 6 done and needs only Pricing, its mandatory course", () => {
  const at = (choices) => logic.standing(data, totalsFor(choices), "ECOM");
  assert.deepEqual(at({}), { done: 6, planned: 6, required: 6, missing: ["Pricing & Revenue Optimisation"], complete: false });
  assert.equal(at({ [PRICING]: "keep" }).complete, true);
});

test("the other specialisations are counted, and their missed mandatory courses named", () => {
  const at = (spec) => logic.standing(data, totalsFor({}), spec);
  assert.deepEqual(["ENT", "MKT", "LSTR"].map((s) => at(s).done), [3, 2, 3]);
  assert.ok(["ENT", "MKT", "LSTR"].every((s) => at(s).missing.length === 1 && !at(s).complete));
});

test("both specialisations land exactly on 6, so New Product matters too", () => {
  const v = logic.verdict(data, withChoices({ [NPSD]: "drop" }));
  assert.deepEqual([v.title, v.detail], ["Operations is short", "Operations has 5 of 6 courses."]);
  assert.equal(logic.verdict(data, withChoices({ [NPSD]: "drop", [PROJECT]: "keep" })).state, "going");
});

test("headline is generated from the data", () => {
  assert.equal(
    logic.headline(totalsFor({}), data.specialisations),
    "Operations needs one more course. Finance needs Advanced Corporate Finance."
  );
});



test("dropping Pricing leaves OPS and FIN unchanged", () => {
  const kept = totalsFor({ [PRICING]: "keep" });
  const dropped = totalsFor({ [PRICING]: "drop" });
  assert.equal(kept.planned, 17);
  assert.equal(dropped.planned, 16);
  for (const spec of logic.SPECS) assert.deepEqual(dropped.specs[spec], kept.specs[spec]);
  assert.deepEqual(logic.mandatoryWarnings(withChoices({ [PRICING]: "drop" })), []);
});

test("dropping Advanced Corporate Finance warns about Finance only", () => {
  const choices = { [ACF]: "drop" };
  const t = totalsFor(choices);
  assert.equal(t.planned, 15);
  assert.equal(t.specs.FIN.planned, 5);
  assert.equal(t.specs.OPS.planned, 6);
  assert.deepEqual(logic.mandatoryWarnings(withChoices(choices)), [
    { spec: "FIN", course: "Advanced Corporate Finance", status: "drop" },
  ]);
});

test("adding Fintech takes Finance to 7", () => {
  const t = totalsFor({ [FINTECH]: "keep" });
  assert.deepEqual([t.planned, t.specs.OPS.planned, t.specs.FIN.planned], [17, 6, 7]);
});

test("adding Project Management takes Operations to 7", () => {
  const t = totalsFor({ [PROJECT]: "keep" });
  assert.deepEqual([t.planned, t.specs.OPS.planned, t.specs.FIN.planned], [17, 7, 6]);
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
  assert.equal(count({ spec: "OPS" }), 7);
  assert.equal(count({ spec: "FIN" }), 7);
  assert.equal(count({ spec: "neither" }), 6);
  assert.equal(count({ term: "6" }), 6);
  assert.equal(count({ spec: "FIN", term: "5" }), 3);
  assert.equal(count({ query: " prabhala " }), 1);
});

test("the verdict follows the plan", () => {
  const say = (choices) => logic.verdict(data, withChoices(choices));
  assert.deepEqual(say({}), {
    state: "going",
    title: "Two courses to go",
    detail: "Operations needs one more course. Finance needs Advanced Corporate Finance.",
  });
  assert.equal(say({ [ACF]: "drop" }).title, "Finance is at risk");
  assert.equal(say({ [ACF]: "drop" }).detail, "Advanced Corporate Finance is mandatory and dropped.");
  assert.equal(say({ [ACF]: "undecided" }).state, "risk");
  assert.equal(say({ [FINTECH]: "keep" }).state, "going");
  assert.equal(say({ [FINTECH]: "keep", [PROJECT]: "keep", [PRICING]: "keep" }).title, "One course too many");
  const finished = data.courses.map((c) => (c.status === "keep" ? { ...c, status: "done" } : c));
  assert.equal(logic.verdict(data, finished).state, "done");
});

test("WAW courses leave 12 to 21 February as the only free stretch", () => {
  const term6 = data.courses.filter((c) => c.term === data.planner.term);
  assert.deepEqual(logic.freeStretches([...term6, ...data.waw], data.planner.start, data.planner.end), [{ from: 39, days: 10 }]);
});

test("Term 6 warns below 5 electives, and says when 5 would break the maximum", () => {
  const at = (choices) => logic.termShortfall(data, withChoices(choices));
  assert.deepEqual(at({}), { kept: 2, min: 5, total: 19, max: 18, conflict: true });
  const five = { [PRICING]: "keep", [FINTECH]: "keep", [PROJECT]: "keep" };
  assert.equal(at(five), null);
  assert.equal(logic.verdict(data, withChoices(five)).title, "One course too many");
  assert.equal(logic.termShortfall({ ...data, planner: { ...data.planner, minElectives: null } }, data.courses), null);
});

test("a job date before Term 6 is corrected to the right year", () => {
  const fix = (text) => logic.correctedJobDate(text, data.planner.start);
  assert.equal(fix("2026-04-10"), "2027-04-10");
  assert.equal(fix("2026-01-02"), "2028-01-02");
  assert.equal(fix("2027-04-10"), null);
  assert.equal(fix(""), null);
  const april = logic.parseLocalDate("2027-04-10");
  assert.ok([...data.courses, ...data.waw].every((c) => !logic.endsAfter(c, april)));
});

test("skipped electives are listed for each specialisation and never counted", () => {
  const count = (spec) => logic.skippedIn(data, spec).length;
  assert.deepEqual([...logic.SPECS, ...logic.TRACKED].map(count), [2, 1, 7, 6, 6, 10]);
  assert.equal(totalsFor({}).planned, 16);
  assert.deepEqual(logic.validateData({ ...data, skipped: [{ name: "Valuation", term: 5, FIN: "counts" }] }), ["Valuation is both listed and skipped"]);
});
