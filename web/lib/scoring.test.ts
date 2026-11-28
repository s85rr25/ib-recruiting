import assert from "node:assert/strict";
import { test } from "node:test";
import type { Analysis } from "./schemas.ts";
import { DEFAULT_HAYDEN } from "./hayden.ts";
import { scoreAnalysis } from "./scoring.ts";
import { maxSimilarity, similarity } from "./similarity.ts";

const base: Analysis = {
  is_investment_banker: true,
  full_name: "Jamie Rivera",
  first_name: "Jamie",
  firm: "Jefferies",
  current_title: "Investment Banking Analyst",
  role_level: "analyst",
  team: "Technology M&A",
  team_category: "tech",
  city: "San Francisco",
  city_region: "sf_bay",
  hooks: [],
  professional_hook: "Moved from consulting into banking",
  conversation_details: [],
  contact_email: "",
};

test("tech M&A analyst in SF with no hooks scores 70", () => {
  assert.deepEqual(scoreAnalysis(base), { total: 70, team: 30, city: 20, seniority: 20, hooks: 0, notIb: false });
});

test("hooks add up but are capped at 30, and each category counts once", () => {
  const s = scoreAnalysis({
    ...base,
    hooks: [
      { category: "soccer", label: "HS soccer", evidence: "Varsity soccer", strength: "strong" },
      { category: "soccer", label: "Club soccer", evidence: "Club soccer", strength: "weak" },
      { category: "band", label: "Marching band", evidence: "Marching band", strength: "strong" },
    ],
  });
  assert.equal(s.hooks, 30);
  assert.equal(s.total, 100);
});

test("not an investment banker scores 0", () => {
  assert.equal(scoreAnalysis({ ...base, is_investment_banker: false }).total, 0);
});

test("healthcare and biotech groups score 0 overall", () => {
  const s = scoreAnalysis({ ...base, team: "Healthcare", team_category: "healthcare" });
  assert.equal(s.total, 0);
  assert.ok(s.excluded);
});

test("tech and consumer get full team points, every other group half", () => {
  assert.equal(scoreAnalysis({ ...base, team_category: "consumer" }).team, 30);
  assert.equal(scoreAnalysis({ ...base, team: "DCM", team_category: "other_group" }).team, 15);
  assert.equal(scoreAnalysis({ ...base, team_category: "unknown" }).team, 15);
});

test("cities rank SF > NY > LA > anywhere else", () => {
  const city = (city_region: string) => scoreAnalysis({ ...base, city_region }).city;
  assert.ok(city("sf_bay") > city("ny") && city("ny") > city("la") && city("la") > city("other"));
  assert.equal(city("unknown"), 0);
});

test("seniority ranks analyst > associate > VP > director > MD", () => {
  const lvl = (role_level: string) => scoreAnalysis({ ...base, role_level }).seniority;
  const order = ["analyst", "associate", "vp", "director", "md"].map(lvl);
  assert.deepEqual([...order].sort((a, b) => b - a), order);
  assert.equal(new Set(order).size, 5);
});

test("a hook Hayden added on his profile page is scored with his weight", () => {
  const hayden = { ...DEFAULT_HAYDEN, hooks: [...DEFAULT_HAYDEN.hooks, { id: "chess", label: "Chess", description: "chess", weight: 10 }] };
  const s = scoreAnalysis({ ...base, hooks: [{ category: "chess", label: "Chess club", evidence: "Chess club", strength: "strong" }] }, hayden);
  assert.equal(s.hooks, 10);
});

test("similarity catches reused paragraphs and ignores different ones", () => {
  const a = "I also play intramural soccer at Cal and noticed you played soccer back in high school.";
  assert.equal(similarity(a, a), 1);
  assert.ok(similarity(a, "I was in marching band too and saw you played trumpet at Michigan.") < 0.1);
  assert.equal(maxSimilarity(a, []), 0);
});
