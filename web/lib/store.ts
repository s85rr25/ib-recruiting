// Saved profiles (for the model comparison script) and the history of personal paragraphs
// (for the "is this paragraph new?" check). Both live in the database (db.ts).
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { linkedinSlug } from "./contacted.ts";
import { dbGet, dbList, dbPut } from "./db.ts";
import { DEFAULT_HAYDEN, HaydenSchema, type Hayden } from "./hayden.ts";
import type { ProfileInput } from "./schemas.ts";

export type StoredDraft = { slug: string; at: string; model: string; personal: string; body: string };

export async function saveProfile(profile: ProfileInput): Promise<void> {
  const slug = linkedinSlug(profile.url);
  if (!slug) return;
  try {
    await dbPut("profiles", slug, profile);
  } catch (err) {
    console.warn("Could not save profile:", err);
  }
}

// Phase 1 saved profiles as files in web/data/profiles; include those too.
async function phase1Profiles(): Promise<ProfileInput[]> {
  const dir = path.join(process.cwd(), "data", "profiles");
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(dir, f), "utf8")) as ProfileInput));
}

export async function loadProfiles(limit?: number): Promise<ProfileInput[]> {
  const saved = (await dbList<ProfileInput>("profiles")).reverse(); // oldest first, a stable test set
  const seen = new Set(saved.map((p) => linkedinSlug(p.url)));
  const all = [...(await phase1Profiles()).filter((p) => !seen.has(linkedinSlug(p.url))), ...saved];
  return limit ? all.slice(0, limit) : all;
}

export async function saveDraft(draft: StoredDraft): Promise<void> {
  try {
    await dbPut("drafts", `${draft.slug}:${draft.at}`, draft);
  } catch (err) {
    console.warn("Could not save draft history:", err);
  }
}

/** Personal paragraphs of the most recent drafts for other people. */
export async function recentPersonalParagraphs(excludeSlug: string, limit = 50): Promise<string[]> {
  return (await dbList<StoredDraft>("drafts"))
    .filter((d) => d.slug !== excludeSlug)
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, limit)
    .map((d) => d.personal);
}

/** Hayden's profile as he last saved it on the dashboard, or the starting values. */
export async function getHayden(): Promise<Hayden> {
  const saved = await dbGet<Hayden>("settings", "hayden").catch(() => null);
  const parsed = HaydenSchema.safeParse({ ...DEFAULT_HAYDEN, ...saved });
  return parsed.success ? parsed.data : DEFAULT_HAYDEN;
}

export async function saveHayden(h: Hayden): Promise<void> {
  await dbPut("settings", "hayden", h);
}
