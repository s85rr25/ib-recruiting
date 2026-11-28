import type { AnalyzeResponse, Analysis, Draft, Profile, Settings } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data: unknown,
  ) {
    super(message);
  }
}

async function call<T>(settings: Settings, path: string, body?: unknown): Promise<T> {
  if (!settings.apiToken) throw new ApiError("Add the API token in Settings first", 0, null);
  let res: Response;
  try {
    res = await fetch(new URL(path, settings.serverUrl), {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-api-token": settings.apiToken },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(`Can't reach the server at ${settings.serverUrl}. Is "npm run dev" running?`, 0, null);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Server error ${res.status}`, res.status, data);
  return data as T;
}

export const analyze = (s: Settings, profile: Profile, force = false) =>
  call<AnalyzeResponse>(s, "/api/analyze", { profile, force });

export type RedraftOptions = { instructions?: string; previousBody?: string };

export const draft = (s: Settings, profile: Profile, analysis: Analysis, redraft: RedraftOptions = {}) =>
  call<Draft>(s, "/api/draft", { profile, analysis, ...redraft });

export type Health = {
  ok: boolean;
  models?: { analyze: string; draft: string };
  claudeKey: boolean;
  sheet: { ok: boolean; contacts?: number; error?: string };
};
export const health = (s: Settings) => call<Health>(s, "/api/health");
