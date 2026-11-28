// Everything the tool knows about Hayden, in one place. Edit this file to change
// his background, the hooks he cares about, or how much each one is worth.

export const HAYDEN = {
  name: "Hayden Toneck",
  school: "UC Berkeley",
  year: "sophomore",
  major: "Economics",
  goal: "investment banking analyst roles",
  interests: ["tech M&A"],
  targetCities: ["San Francisco Bay Area", "Los Angeles", "New York"],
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
} as const;

export const HOOK_CATEGORIES = [
  "diamond_bar",
  "berkeley",
  "soccer",
  "band",
  "golf",
  "filipino",
  "running",
  "california",
  "other",
] as const;
export type HookCategory = (typeof HOOK_CATEGORIES)[number];

// Points for a strong hook in each category. Medium and weak hooks get a fraction.
export const HOOK_WEIGHTS: Record<HookCategory, number> = {
  diamond_bar: 25,
  berkeley: 20,
  soccer: 20,
  band: 20,
  golf: 20,
  filipino: 15,
  running: 12,
  california: 8,
  other: 8,
};

export const HOOK_DESCRIPTIONS: Record<HookCategory, string> = {
  diamond_bar: "grew up in or went to school in Diamond Bar, CA (or nearby Walnut / Chino Hills / Rowland Heights)",
  berkeley: "UC Berkeley alum or attended Berkeley (Haas, Econ, any program)",
  soccer: "played soccer at any level (high school, club, college, intramural)",
  band: "marching band, jazz band, wind ensemble, orchestra, or played an instrument (trumpet, guitar, drums...)",
  golf: "golf at any level: plays golf, golf team, caddie, worked at a golf course or country club",
  filipino: "Filipino heritage, Filipino student association, or other clear Filipino ties",
  running: "running, cross country, track, marathons",
  california: "grew up in California or went to a California school (not Berkeley)",
  other: "any other genuine shared interest with Hayden",
};

// The subject line is fixed. {Bank} is the firm name.
export function subjectFor(firm: string): string {
  const known = firm.trim() && !/^unknown$/i.test(firm.trim());
  return `UC Berkeley Sophomore Interested in ${known ? firm.trim() : "Investment Banking"}`;
}

// Hayden's real email to Lizzie He (Jefferies, tech M&A), used as the style reference.
export const EXAMPLE_EMAIL = `Hi Lizzie,

I hope this email finds you well! My name is Hayden Toneck, and I'm a sophomore at UC Berkeley studying Economics. I'm very interested in pursuing a career in investment banking, and I would really appreciate the chance to learn more about your path to Jefferies and what led you to tech M&A.

I also play intramural soccer at Cal and noticed you played soccer back in high school. I'm curious what got you into soccer, and if you still get a chance to play.

I know you have an extremely busy schedule, especially with Thanksgiving this week, but if you have some availability after the holiday, I'd be grateful for 15 minutes for a brief call. I'm in the city a couple times a week, so I could grab coffee in person as well. I've attached my resume for your convenience.

I hope you have a great rest of your day, and no rush to respond!

Warm regards,
Hayden Toneck`;

export const SIGN_OFF = `I hope you have a great rest of your day, and no rush to respond!

Warm regards,
Hayden Toneck`;
