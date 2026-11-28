// Hayden's profile: his background, the hooks he cares about and how much each is worth.
// These are the starting values. Hayden edits his own copy on the dashboard's Profile page,
// which is saved in the database (see profile.ts) and used for every score and draft.
import { z } from "zod";

export const HookDefSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/).max(40),
  label: z.string().min(1).max(60),
  description: z.string().min(1).max(300),
  weight: z.number().int().min(0).max(30),
});
export type HookDef = z.infer<typeof HookDefSchema>;

export const HaydenSchema = z.object({
  name: z.string().min(1).max(80),
  school: z.string().min(1).max(80),
  year: z.string().min(1).max(40),
  major: z.string().min(1).max(80),
  goal: z.string().min(1).max(200),
  interests: z.array(z.string().max(80)).max(10),
  inPersonCity: z.string().max(80),
  background: z.array(z.string().min(1).max(300)).min(1).max(40),
  hooks: z.array(HookDefSchema).min(1).max(30),
  exampleEmail: z.string().min(50).max(5000),
  signOff: z.string().min(5).max(500),
  followUpDays: z.object({ first: z.number().int().min(1).max(60), second: z.number().int().min(1).max(60) }),
  dailyGoal: z.number().int().min(1).max(500),
});
export type Hayden = z.infer<typeof HaydenSchema>;

// Hayden's real email to Lizzie He (Jefferies, tech M&A), used as the style reference.
const EXAMPLE_EMAIL = `Hi Lizzie,

I hope this email finds you well! My name is Hayden Toneck, and I'm a sophomore at UC Berkeley studying Economics. I'm very interested in pursuing a career in investment banking, and I would really appreciate the chance to learn more about your path to Jefferies and what led you to tech M&A.

I also play intramural soccer at Cal and noticed you played soccer back in high school. I'm curious what got you into soccer, and if you still get a chance to play.

I know you have an extremely busy schedule, especially with Thanksgiving this week, but if you have some availability after the holiday, I'd be grateful for 15 minutes for a brief call. I'm in the city a couple times a week, so I could grab coffee in person as well. I've attached my resume for your convenience.

I hope you have a great rest of your day, and no rush to respond!

Warm regards,
Hayden Toneck`;

export const DEFAULT_HAYDEN: Hayden = {
  name: "Hayden Toneck",
  school: "UC Berkeley",
  year: "sophomore",
  major: "Economics",
  goal: "investment banking analyst roles",
  interests: ["tech M&A", "consumer"],
  inPersonCity: "San Francisco",
  background: [
    "Sophomore at UC Berkeley studying Economics",
    "Plays intramural soccer at Cal",
    "Marching band and jazz band musician",
    "Runner",
    "Golfer",
    "Filipino",
    "Grew up in Diamond Bar, California",
  ],
  hooks: [
    { id: "diamond_bar", label: "Diamond Bar", weight: 25, description: "grew up in or went to school in Diamond Bar, CA (or nearby Walnut / Chino Hills / Rowland Heights)" },
    { id: "berkeley", label: "Berkeley", weight: 20, description: "UC Berkeley alum or attended Berkeley (Haas, Econ, any program)" },
    { id: "soccer", label: "Soccer", weight: 20, description: "played soccer at any level (high school, club, college, intramural)" },
    { id: "band", label: "Band", weight: 20, description: "marching band, jazz band, wind ensemble, orchestra, or played an instrument (trumpet, guitar, drums...)" },
    { id: "golf", label: "Golf", weight: 20, description: "golf at any level: plays golf, golf team, caddie, worked at a golf course or country club" },
    { id: "filipino", label: "Filipino", weight: 15, description: "Filipino heritage, Filipino student association, or other clear Filipino ties" },
    { id: "running", label: "Running", weight: 12, description: "running, cross country, track, marathons" },
    { id: "california", label: "California", weight: 8, description: "grew up in California or went to a California school (not Berkeley)" },
    { id: "other", label: "Other", weight: 8, description: "any other genuine shared interest with Hayden" },
  ],
  exampleEmail: EXAMPLE_EMAIL,
  signOff: `I hope you have a great rest of your day, and no rush to respond!

Warm regards,
Hayden Toneck`,
  followUpDays: { first: 7, second: 7 },
  dailyGoal: 50,
};

/** Hook ids Claude may use. "other" is always available. */
export function hookIds(h: Hayden): [string, ...string[]] {
  const ids = h.hooks.map((x) => x.id);
  return (ids.includes("other") ? ids : [...ids, "other"]) as [string, ...string[]];
}

/** "Soccer" -> "soccer", "Cal Band!" -> "cal_band" */
export function hookIdFor(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "hook";
}

// The subject line is fixed. {Bank} is the firm name.
export function subjectFor(firm: string): string {
  const known = firm.trim() && !/^unknown$/i.test(firm.trim());
  return `UC Berkeley Sophomore Interested in ${known ? firm.trim() : "Investment Banking"}`;
}
