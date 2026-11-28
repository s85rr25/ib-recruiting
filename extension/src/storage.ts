import type { Entry, ProfileRecord, Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: "http://localhost:3000",
  apiToken: "",
  autoScore: true,
  dailyGoal: 50,
};

type Today = { date: string; entries: Entry[] };

function localDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings as Partial<Settings> | undefined) };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ settings });
}

export async function getRecord(slug: string): Promise<ProfileRecord | undefined> {
  const { records } = await chrome.storage.local.get("records");
  return (records as Record<string, ProfileRecord> | undefined)?.[slug];
}

export async function saveRecord(record: ProfileRecord): Promise<void> {
  const { records } = await chrome.storage.local.get("records");
  await chrome.storage.local.set({ records: { ...(records as object | undefined), [record.slug]: record } });
}

/** Today's list. A new day starts an empty list. */
export async function getToday(): Promise<Today> {
  const { today } = await chrome.storage.local.get("today");
  const t = today as Today | undefined;
  return t && t.date === localDate() ? t : { date: localDate(), entries: [] };
}

export async function saveEntries(entries: Entry[]): Promise<void> {
  await chrome.storage.local.set({ today: { date: localDate(), entries } });
}

export async function upsertEntry(entry: Entry): Promise<Entry[]> {
  const { entries } = await getToday();
  const next = [...entries.filter((e) => e.slug !== entry.slug), entry];
  await saveEntries(next);
  return next;
}

export function linkedinSlug(url: string | undefined): string | null {
  const m = url ? /linkedin\.com\/in\/([^/?#\s]+)/i.exec(url) : null;
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return m[1].toLowerCase();
  }
}
