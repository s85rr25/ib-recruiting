import { DEFAULT_HAYDEN, type Hayden } from "./hayden.ts";
import type { Analysis } from "./schemas.ts";

// Score out of 100: team 30 + city 20 + seniority 20 + hooks 30.
// Tech and consumer groups get full team points, healthcare and biotech score 0 overall,
// every other group (DCM, ECM, regional, restructuring, generalist M&A...) gets half.
const TEAM_POINTS: Record<string, number> = {
  tech: 30,
  consumer: 30,
  healthcare: 0,
  other_group: 15,
  unknown: 15,
};

// SF > NY > LA > anywhere else. The city is the current Experience entry's location.
const CITY_POINTS: Record<string, number> = {
  sf_bay: 20,
  ny: 15,
  la: 10,
  other: 0,
  unknown: 0,
};

// Analysts > associates > VPs > directors > MDs.
const LEVEL_POINTS: Record<string, number> = {
  analyst: 20,
  associate: 15,
  vp: 10,
  director: 6,
  md: 3,
  intern: 5,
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
  /** Why the whole score is 0 even though they're a banker, e.g. a healthcare group. */
  excluded?: string;
};

export function scoreAnalysis(a: Analysis, hayden: Hayden = DEFAULT_HAYDEN): ScoreBreakdown {
  const zero = { total: 0, team: 0, city: 0, seniority: 0, hooks: 0 };
  if (!a.is_investment_banker) return { ...zero, notIb: true };
  if (a.team_category === "healthcare") {
    return { ...zero, notIb: false, excluded: "Healthcare or biotech group, so the score is 0" };
  }
  const weights = new Map(hayden.hooks.map((h) => [h.id, h.weight]));
  const otherWeight = weights.get("other") ?? 0;
  // Count each hook category once (the strongest instance), so two soccer lines don't double up.
  const best = new Map<string, number>();
  for (const h of a.hooks) {
    const pts = (weights.get(h.category) ?? otherWeight) * STRENGTH_FACTOR[h.strength];
    best.set(h.category, Math.max(best.get(h.category) ?? 0, pts));
  }
  const hooks = Math.min(HOOK_CAP, Math.round([...best.values()].reduce((s, p) => s + p, 0)));
  const team = TEAM_POINTS[a.team_category] ?? TEAM_POINTS.unknown;
  const city = CITY_POINTS[a.city_region] ?? 0;
  const seniority = LEVEL_POINTS[a.role_level] ?? 0;
  return { total: team + city + seniority + hooks, team, city, seniority, hooks, notIb: false };
}
