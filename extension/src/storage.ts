import type { ProfileRecord, Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: "http://localhost:3000",
  apiToken: "",
  autoScore: true,
  readShowAll: true,
};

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

export function linkedinSlug(url: string | undefined): string | null {
  const m = url ? /linkedin\.com\/in\/([^/?#\s]+)/i.exec(url) : null;
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return m[1].toLowerCase();
  }
}
