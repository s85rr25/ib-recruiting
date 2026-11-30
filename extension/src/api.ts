import type { AnalyzeResponse, Analysis, Entry, Profile, Score, Settings, TodayList } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data: unknown,
  ) {
    super(message);
  }
}

async function call<T>(settings: Settings, path: string, body?: unknown, method?: string): Promise<T> {
  if (!settings.apiToken) throw new ApiError("Add the API token in Settings first", 0, null);
  let res: Response;
  try {
    res = await fetch(new URL(path, settings.serverUrl), {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", "x-api-token": settings.apiToken },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(`Can't reach the server at ${settings.serverUrl}. Check the server URL in Settings.`, 0, null);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Server error ${res.status}`, res.status, data);
  return data as T;
}

export const analyze = (s: Settings, profile: Profile, force = false) =>
  call<AnalyzeResponse>(s, "/api/analyze", { profile, force });

/** Adds the person to the dashboard. No email is drafted until Hayden asks for one there. */
export const addContact = (s: Settings, profile: Profile, analysis: Analysis, score: Score) =>
  call<{ contact: Entry }>(s, "/api/contacts", { profile, analysis, score });

export const todayList = (s: Settings) => call<TodayList>(s, "/api/contacts");

export const removeContact = (s: Settings, slug: string) =>
  call<{ ok: boolean }>(s, `/api/contacts/${encodeURIComponent(slug)}`, undefined, "DELETE");

export type Health = {
  ok: boolean;
  models?: { analyze: string; draft: string };
  claudeKey: boolean;
  storage?: string;
  sheet: { ok: boolean; contacts?: number; error?: string };
};
export const health = (s: Settings) => call<Health>(s, "/api/health");
