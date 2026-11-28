import { z } from "zod";
import { HOOK_CATEGORIES } from "./hayden.ts";

// What the extension sends: the visible text of a LinkedIn profile the user opened.
export const ProfileInputSchema = z.object({
  url: z.string().url(),
  name: z.string(),
  text: z.string().min(50).max(40000),
});
export type ProfileInput = z.infer<typeof ProfileInputSchema>;

// What Claude extracts from a profile. Scoring happens in code (scoring.ts), not in the model.
export const AnalysisSchema = z.object({
  is_investment_banker: z
    .boolean()
    .describe("True only if their CURRENT job is investment banking (M&A, coverage group, ECM/DCM, restructuring) at a bank or advisory firm."),
  full_name: z.string(),
  first_name: z.string().describe("The name to greet them by, e.g. 'Lizzie'."),
  firm: z.string().describe("Current firm, short common name, e.g. 'Jefferies', 'Goldman Sachs', 'Houlihan Lokey'."),
  current_title: z.string(),
  role_level: z.enum(["intern", "analyst", "associate", "vp_plus", "other"]),
  team: z.string().describe("Current group or team, e.g. 'Technology M&A', 'TMT', 'Healthcare'. 'Unknown' if not stated."),
  team_category: z.enum(["tech_ma", "tmt_coverage", "ma_generalist", "other_group", "unknown"]),
  city: z.string(),
  city_region: z.enum(["sf_bay", "la", "ny", "other", "unknown"]),
  hooks: z
    .array(
      z.object({
        category: z.enum(HOOK_CATEGORIES),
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
export type Analysis = z.infer<typeof AnalysisSchema>;

// Claude writes the three middle paragraphs; code adds the greeting and the fixed sign-off.
export const DraftSchema = z.object({
  intro_paragraph: z.string(),
  personal_paragraph: z.string(),
  ask_paragraph: z.string(),
});
export type DraftParts = z.infer<typeof DraftSchema>;

export const DraftRequestSchema = z.object({
  profile: ProfileInputSchema,
  analysis: AnalysisSchema,
  // Set on a redraft: Hayden's optional note ("shorter", "ask about golf") and the draft being replaced.
  instructions: z.string().max(500).optional(),
  previousBody: z.string().max(5000).optional(),
});
