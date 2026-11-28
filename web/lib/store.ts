// Phase 1 keeps captured profiles and drafts as local files under web/data/ (gitignored).
// They feed the model comparison script and the "is this paragraph new?" check.
// Phase 2 moves this to the database.
import { mkdir, readFile, readdir, writeFile, appendFile } from "node:fs/promises";
import path from "node:path";
import type { ProfileInput } from "./schemas.ts";
import { linkedinSlug } from "./contacted.ts";

const DATA_DIR = path.join(process.cwd(), "data");
const PROFILES_DIR = path.join(DATA_DIR, "profiles");
const DRAFTS_FILE = path.join(DATA_DIR, "drafts.jsonl");

export type StoredDraft = { slug: string; at: string; model: string; personal: string; body: string };

export async function saveProfile(profile: ProfileInput): Promise<void> {
  const slug = linkedinSlug(profile.url);
  if (!slug) return;
  try {
    await mkdir(PROFILES_DIR, { recursive: true });
    await writeFile(path.join(PROFILES_DIR, `${slug}.json`), JSON.stringify(profile, null, 2));
  } catch (err) {
    console.warn("Could not save profile locally:", err);
  }
}

export async function loadProfiles(limit?: number): Promise<ProfileInput[]> {
  const files = (await readdir(PROFILES_DIR).catch(() => [])).filter((f) => f.endsWith(".json")).sort();
  const picked = limit ? files.slice(0, limit) : files;
  return Promise.all(picked.map(async (f) => JSON.parse(await readFile(path.join(PROFILES_DIR, f), "utf8"))));
}

export async function saveDraft(draft: StoredDraft): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    await appendFile(DRAFTS_FILE, JSON.stringify(draft) + "\n");
  } catch (err) {
    console.warn("Could not save draft locally:", err);
  }
}

/** Personal paragraphs of the most recent drafts for other people. */
export async function recentPersonalParagraphs(excludeSlug: string, limit = 50): Promise<string[]> {
  const text = await readFile(DRAFTS_FILE, "utf8").catch(() => "");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as StoredDraft)
    .filter((d) => d.slug !== excludeSlug)
    .slice(-limit)
    .map((d) => d.personal);
}
