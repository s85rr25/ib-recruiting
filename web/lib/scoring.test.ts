import assert from "node:assert/strict";
import { test } from "node:test";
import type { Analysis } from "./schemas.ts";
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
  team_category: "tech_ma",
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

test("similarity catches reused paragraphs and ignores different ones", () => {
  const a = "I also play intramural soccer at Cal and noticed you played soccer back in high school.";
  assert.equal(similarity(a, a), 1);
  assert.ok(similarity(a, "I was in marching band too and saw you played trumpet at Michigan.") < 0.1);
  assert.equal(maxSimilarity(a, []), 0);
});
