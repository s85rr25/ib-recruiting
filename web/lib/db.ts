// A tiny document store: named collections of JSON values keyed by id.
// With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set, it uses one Supabase table
// (supabase/schema.sql) through Supabase's REST API. Otherwise it keeps one JSON file per
// collection under web/data/db/, which is fine on a laptop but not on Vercel.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export type CollectionName = "profiles" | "contacts" | "drafts" | "settings";

export function supabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function storageLabel(): string {
  return supabaseConfigured() ? "Supabase" : "local files (web/data/db)";
}

// ---------- Supabase ----------

async function supa(method: string, query: string, body?: unknown, prefer?: string): Promise<unknown> {
  const base = process.env.SUPABASE_URL!.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(`${base}/rest/v1/records?${query}`, {
    method,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(prefer ? { prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Supabase ${method} failed (${res.status}): ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const eq = (v: string) => `eq.${encodeURIComponent(v)}`;

// ---------- Local files ----------

const DB_DIR = path.join(process.cwd(), "data", "db");
const fileLocks = new Map<string, Promise<unknown>>();

async function readFileCollection(name: string): Promise<Record<string, unknown>> {
  const text = await readFile(path.join(DB_DIR, `${name}.json`), "utf8").catch(() => "");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

// Serialize writes per collection so two requests can't overwrite each other's changes.
function withFileLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  const prev = fileLocks.get(name) ?? Promise.resolve();
  const next = prev.then(work, work);
  fileLocks.set(name, next.catch(() => undefined));
  return next;
}

async function writeFileCollection(name: string, data: Record<string, unknown>): Promise<void> {
  if (process.env.VERCEL) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY: Vercel can't store local files");
  await mkdir(DB_DIR, { recursive: true });
  const file = path.join(DB_DIR, `${name}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify(data, null, 1));
  await rename(`${file}.tmp`, file);
}

// ---------- Public API ----------

export async function dbGet<T>(collection: CollectionName, id: string): Promise<T | null> {
  if (supabaseConfigured()) {
    const rows = (await supa("GET", `select=data&collection=${eq(collection)}&id=${eq(id)}`)) as { data: T }[];
    return rows[0]?.data ?? null;
  }
  return ((await readFileCollection(collection))[id] as T | undefined) ?? null;
}

/** Every value in a collection, most recently updated first. */
export async function dbList<T>(collection: CollectionName): Promise<T[]> {
  if (supabaseConfigured()) {
    const rows = (await supa("GET", `select=data&collection=${eq(collection)}&order=updated_at.desc&limit=5000`)) as { data: T }[];
    return rows.map((r) => r.data);
  }
  return Object.values(await readFileCollection(collection)).reverse() as T[];
}

export async function dbPut<T>(collection: CollectionName, id: string, data: T): Promise<void> {
  if (supabaseConfigured()) {
    await supa(
      "POST",
      "on_conflict=collection,id",
      [{ collection, id, data, updated_at: new Date().toISOString() }],
      "resolution=merge-duplicates,return=minimal",
    );
    return;
  }
  await withFileLock(collection, async () => {
    const all = await readFileCollection(collection);
    delete all[id]; // re-insert at the end so "most recently updated" order holds
    all[id] = data;
    await writeFileCollection(collection, all);
  });
}

export async function dbDelete(collection: CollectionName, id: string): Promise<void> {
  if (supabaseConfigured()) {
    await supa("DELETE", `collection=${eq(collection)}&id=${eq(id)}`, undefined, "return=minimal");
    return;
  }
  await withFileLock(collection, async () => {
    const all = await readFileCollection(collection);
    delete all[id];
    await writeFileCollection(collection, all);
  });
}

/** Read, change and save one value. Changes to the same id in this process run one at a time. */
const updateLocks = new Map<string, Promise<unknown>>();
export function dbUpdate<T>(collection: CollectionName, id: string, change: (current: T | null) => T | null): Promise<T | null> {
  const key = `${collection}/${id}`;
  const prev = updateLocks.get(key) ?? Promise.resolve();
  const run = async () => {
    const next = change(await dbGet<T>(collection, id));
    if (next) await dbPut(collection, id, next);
    return next;
  };
  const p = prev.then(run, run);
  updateLocks.set(key, p.catch(() => undefined));
  return p;
}
