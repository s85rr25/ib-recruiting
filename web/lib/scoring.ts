import { HOOK_WEIGHTS } from "./hayden.ts";
import type { Analysis } from "./schemas.ts";

// Score out of 100: team 30 + city 20 + seniority 20 + hooks 30.
const TEAM_POINTS: Record<Analysis["team_category"], number> = {
  tech_ma: 30,
  tmt_coverage: 25,
  ma_generalist: 15,
  other_group: 10,
  unknown: 5,
};

const CITY_POINTS: Record<Analysis["city_region"], number> = {
  sf_bay: 20,
  la: 15,
  ny: 15,
  other: 5,
  unknown: 5,
};

const LEVEL_POINTS: Record<Analysis["role_level"], number> = {
  analyst: 20,
  associate: 12,
  intern: 5,
  vp_plus: 3,
  other: 0,
};

const STRENGTH_FACTOR = { strong: 1, medium: 0.6, weak: 0.3 } as const;
const HOOK_CAP = 30;

export type ScoreBreakdown = {
  total: number;
  team: number;
  city: number;
  seniority: number;
  hooks: number;
  notIb: boolean;
};

export function scoreAnalysis(a: Analysis): ScoreBreakdown {
  if (!a.is_investment_banker) {
    return { total: 0, team: 0, city: 0, seniority: 0, hooks: 0, notIb: true };
  }
  // Count each hook category once (the strongest instance), so two soccer lines don't double up.
  const best = new Map<string, number>();
  for (const h of a.hooks) {
    const pts = HOOK_WEIGHTS[h.category] * STRENGTH_FACTOR[h.strength];
    best.set(h.category, Math.max(best.get(h.category) ?? 0, pts));
  }
  const hooks = Math.min(HOOK_CAP, Math.round([...best.values()].reduce((s, p) => s + p, 0)));
  const team = TEAM_POINTS[a.team_category];
  const city = CITY_POINTS[a.city_region];
  const seniority = LEVEL_POINTS[a.role_level];
  return { total: team + city + seniority + hooks, team, city, seniority, hooks, notIb: false };
}
