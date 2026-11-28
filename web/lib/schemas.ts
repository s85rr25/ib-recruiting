import { z } from "zod";

// What the extension sends: the visible text of a LinkedIn profile the user opened.
export const ProfileInputSchema = z.object({
  url: z.string().url(),
  name: z.string(),
  text: z.string().min(50).max(40000),
});
export type ProfileInput = z.infer<typeof ProfileInputSchema>;

export const ROLE_LEVELS = ["analyst", "associate", "vp", "director", "md", "intern", "other"] as const;
export const TEAM_CATEGORIES = ["tech", "consumer", "healthcare", "other_group", "unknown"] as const;
export const CITY_REGIONS = ["sf_bay", "ny", "la", "other", "unknown"] as const;

/**
 * What Claude extracts from a profile. Scoring happens in code (scoring.ts), not in the model.
 * Hook categories come from Hayden's editable profile, so the schema is built per call.
 */
export function analysisSchema(hookIds: [string, ...string[]]) {
  return z.object({
    is_investment_banker: z
      .boolean()
      .describe("True only if their CURRENT job is investment banking (M&A, coverage group, ECM/DCM, restructuring) at a bank or advisory firm."),
    full_name: z.string(),
    first_name: z.string().describe("The name to greet them by, e.g. 'Lizzie'."),
    firm: z.string().describe("Current firm, short common name, e.g. 'Jefferies', 'Goldman Sachs', 'Houlihan Lokey'."),
    current_title: z.string(),
    role_level: z.enum(ROLE_LEVELS),
    team: z.string().describe("Current group or team, e.g. 'Technology M&A', 'Consumer & Retail', 'DCM'. 'Unknown' if not stated."),
    team_category: z.enum(TEAM_CATEGORIES),
    city: z.string().describe("Location of the CURRENT Experience entry, not the location under the headline. 'Unknown' if that entry has none."),
    city_region: z.enum(CITY_REGIONS),
    hooks: z
      .array(
        z.object({
          category: z.enum(hookIds),
          label: z.string().describe("Short label, e.g. 'High school soccer'."),
          evidence: z.string().describe("Exact text copied from the profile that proves this hook."),
          strength: z.enum(["strong", "medium", "weak"]),
        }),
      )
      .describe("Up to 4 things this person shares with Hayden. Empty if none. Never guess."),
    professional_hook: z
      .string()
      .describe("One specific professional detail worth asking about (their path, a past role, their group). Must come from the profile."),
    conversation_details: z
      .array(z.object({ detail: z.string(), evidence: z.string() }))
      .describe(
        "Up to 3 specific, memorable things about this person worth asking about even if Hayden doesn't share them: a past job (PE internship, years as a caddie), a club, a startup, a language, a sport, an award. Evidence quoted from the profile.",
      ),
    contact_email: z
      .string()
      .describe("An email address the person lists on their profile (often in About or Contact info). Empty string if none."),
  });
}

// The same shape, loosened for analyses sent back by the extension (older ones may use
// categories from before the scoring rules or Hayden's hooks changed).
export const AnalysisInputSchema = z.object({
  is_investment_banker: z.boolean(),
  full_name: z.string(),
  first_name: z.string(),
  firm: z.string(),
  current_title: z.string(),
  role_level: z.string(),
  team: z.string(),
  team_category: z.string(),
  city: z.string(),
  city_region: z.string(),
  hooks: z.array(z.object({ category: z.string(), label: z.string(), evidence: z.string(), strength: z.enum(["strong", "medium", "weak"]) })),
  professional_hook: z.string(),
  conversation_details: z.array(z.object({ detail: z.string(), evidence: z.string() })).default([]),
  contact_email: z.string().default(""),
});
export type Analysis = z.infer<typeof AnalysisInputSchema>;

// Claude writes the three middle paragraphs; code adds the greeting and the fixed sign-off.
export const DraftSchema = z.object({
  intro_paragraph: z.string(),
  personal_paragraph: z.string(),
  ask_paragraph: z.string(),
});
export type DraftParts = z.infer<typeof DraftSchema>;

export const FollowUpSchema = z.object({ body: z.string() });

export const ScoreSchema = z.object({
  total: z.number(),
  team: z.number(),
  city: z.number(),
  seniority: z.number(),
  hooks: z.number(),
  notIb: z.boolean(),
  excluded: z.string().optional(),
});

export const DraftRequestSchema = z.object({
  profile: ProfileInputSchema,
  analysis: AnalysisInputSchema,
  // Set on a redraft: Hayden's optional note ("shorter", "ask about golf") and the draft being replaced.
  instructions: z.string().max(500).optional(),
  previousBody: z.string().max(5000).optional(),
});
