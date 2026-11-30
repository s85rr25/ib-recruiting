// Mirrors the shapes returned by web/app/api/*.

export type Profile = { url: string; name: string; text: string };

export type Hook = { category: string; label: string; evidence: string; strength: "strong" | "medium" | "weak" };

export type Analysis = {
  is_investment_banker: boolean;
  full_name: string;
  first_name: string;
  firm: string;
  current_title: string;
  role_level: string;
  team: string;
  team_category: string;
  city: string;
  city_region: string;
  hooks: Hook[];
  professional_hook: string;
  conversation_details: { detail: string; evidence: string }[];
  contact_email: string;
};

export type Score = { total: number; team: number; city: number; seniority: number; hooks: number; notIb: boolean; excluded?: string };

export type Contacted = { status: "contacted" | "possible" | "new"; reasons: string[] };

export type AnalyzeResponse = { contacted: Contacted; analysis?: Analysis; score?: Score };

/** Everything known about one scored profile, cached by LinkedIn slug. */
export type ProfileRecord = {
  slug: string;
  profile: Profile;
  result: AnalyzeResponse;
  scoredAt: string;
  /** Hayden's manual score, replacing Claude's until he resets it or rescores. */
  override?: Score;
};

/** A person on the dashboard, as the server lists them. */
export type Entry = {
  slug: string;
  url: string;
  name: string;
  firm: string;
  title: string;
  score: { total: number };
  status: "new" | "drafting" | "ready" | "error" | "queued" | "in_gmail" | "sent" | "replied";
  day: string;
};

export type TodayList = { day: string; goal: number; today: number; contacts: Entry[] };

export type Settings = { serverUrl: string; apiToken: string; autoScore: boolean; readShowAll: boolean };
