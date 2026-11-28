// Reads every tab of Hayden's sheet with a read-only Google service account.
// The sheet must be shared with the service account's client_email (Viewer is enough).
import { GoogleAuth } from "google-auth-library";
import { buildIndex, type ContactedIndex, type SheetTab } from "./contacted.ts";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets.readonly"];
const CACHE_MS = 5 * 60 * 1000;

let cache: ContactedIndex | null = null;

export function sheetConfigured(): boolean {
  return Boolean(
    process.env.SHEET_ID && (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_FILE),
  );
}

function auth(): GoogleAuth {
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  return json
    ? new GoogleAuth({ credentials: JSON.parse(json), scopes: SCOPES })
    : new GoogleAuth({ keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_FILE, scopes: SCOPES });
}

export async function fetchTabs(): Promise<SheetTab[]> {
  const id = process.env.SHEET_ID;
  if (!id) throw new Error("SHEET_ID is not set");
  const client = await auth().getClient();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;

  const meta = await client.request<{ sheets: { properties: { title: string } }[] }>({
    url: `${base}?fields=sheets.properties.title`,
  });
  const titles = meta.data.sheets.map((s) => s.properties.title);

  const params = new URLSearchParams();
  for (const t of titles) params.append("ranges", `'${t.replace(/'/g, "''")}'`);
  const values = await client.request<{ valueRanges: { values?: string[][] }[] }>({
    url: `${base}/values:batchGet?${params.toString()}`,
  });
  return titles.map((title, i) => ({ title, rows: values.data.valueRanges[i]?.values ?? [] }));
}

export async function getContactedIndex(force = false): Promise<ContactedIndex> {
  if (!force && cache && Date.now() - cache.builtAt < CACHE_MS) return cache;
  cache = buildIndex(await fetchTabs());
  return cache;
}
