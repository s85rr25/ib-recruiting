// Hayden's sheet, through a Google service account (share the sheet with its client_email).
//
// Reading: every tab, including the links behind cells, so a name linked to a LinkedIn
// profile still counts as contacted. Writing: ONLY the Tool tab. Every write goes through
// writeToolRow(), which refuses any other tab, so his own tabs are never changed.
import { GoogleAuth } from "google-auth-library";
import { buildIndex, linkedinSlug, type ContactedIndex, type SheetTab } from "./contacted.ts";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const CACHE_MS = 5 * 60 * 1000;

// Fixed on purpose (not an env var), so a typo can never point writes at one of his tabs.
export const TOOL_TAB = "Tool";

let cache: ContactedIndex | null = null;
let authClient: GoogleAuth | null = null;

export function sheetConfigured(): boolean {
  return Boolean(
    process.env.SHEET_ID && (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_FILE),
  );
}

function auth(): GoogleAuth {
  if (authClient) return authClient;
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  authClient = json
    ? new GoogleAuth({ credentials: JSON.parse(json), scopes: SCOPES })
    : new GoogleAuth({ keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_FILE, scopes: SCOPES });
  return authClient;
}

function base(): string {
  const id = process.env.SHEET_ID;
  if (!id) throw new Error("SHEET_ID is not set");
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
}

async function request<T>(opts: { url: string; method?: "GET" | "POST" | "PUT"; data?: unknown }): Promise<T> {
  const client = await auth().getClient();
  const res = await client.request<T>({ ...opts, url: `${base()}${opts.url}` });
  return res.data;
}

const quote = (title: string) => `'${title.replace(/'/g, "''")}'`;

type Cell = {
  formattedValue?: string;
  hyperlink?: string;
  textFormatRuns?: { format?: { link?: { uri?: string } } }[];
  chipRuns?: { chip?: { richLinkProperties?: { uri?: string } } }[];
};

/** Every tab's rows. Each cell is its shown text plus any links inside it. */
export async function fetchTabs(): Promise<SheetTab[]> {
  const fields =
    "sheets(properties(title),data(rowData(values(formattedValue,hyperlink,textFormatRuns(format(link(uri))),chipRuns(chip(richLinkProperties(uri)))))))";
  const data = await request<{
    sheets: { properties: { title: string }; data?: { rowData?: { values?: Cell[] }[] }[] }[];
  }>({ url: `?includeGridData=true&fields=${encodeURIComponent(fields)}` });

  return data.sheets.map((s) => ({
    title: s.properties.title,
    rows: (s.data ?? []).flatMap((d) =>
      (d.rowData ?? []).map((r) =>
        (r.values ?? []).map((c) => {
          const links = [
            c.hyperlink,
            ...(c.textFormatRuns ?? []).map((t) => t.format?.link?.uri),
            ...(c.chipRuns ?? []).map((t) => t.chip?.richLinkProperties?.uri),
          ].filter(Boolean);
          return [c.formattedValue ?? "", ...links].join(" ").trim();
        }),
      ),
    ),
  }));
}

export async function getContactedIndex(force = false): Promise<ContactedIndex> {
  if (!force && cache && Date.now() - cache.builtAt < CACHE_MS) return cache;
  cache = buildIndex(await fetchTabs());
  return cache;
}

// ---------- Writing the Tool tab ----------

// Tool tab columns, A to T. A-N match The List so rows can be copied between tabs.
export const TOOL_COLUMNS = [
  "", "Name", "Bank", "Linkedin", "Loc", "Email", "", "Hook", "Chat Date", "Date Sent",
  "1st Follow Up", "2nd Follow up", "", "Comments", "Score", "Role", "Team", "Hook details", "Subject", "Draft",
] as const;

/** Values the tool fills in. Columns left out (Chat Date, Comments) are Hayden's after the row exists. */
export type ToolRow = {
  name: string;
  bank: string;
  linkedin: string;
  loc: string;
  email: string;
  hook: string;
  dateSent?: string;
  followUp1?: string;
  followUp2?: string;
  comment?: string; // only written when the row is created
  score: number;
  role: string;
  team: string;
  hookDetails: string;
  subject: string;
  draft: string;
};

// Text that Sheets would read as a formula gets a leading apostrophe.
const safe = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v);

/** Adds or updates this person's row on the Tool tab, matched by LinkedIn URL. Returns the row number. */
export async function writeToolRow(row: ToolRow): Promise<number> {
  const tab = quote(TOOL_TAB);
  const slug = linkedinSlug(row.linkedin);
  const existing = await request<{ values?: string[][] }>({
    url: `/values/${encodeURIComponent(`${tab}!A1:T`)}?valueRenderOption=FORMATTED_VALUE`,
  });
  const rows = existing.values ?? [];
  let index = rows.findIndex((r, i) => i > 0 && slug !== null && linkedinSlug(r[3] ?? "") === slug);
  const isNew = index < 0;
  if (isNew) index = Math.max(rows.length, 1);
  const old = rows[index] ?? [];

  const keep = (col: number) => old[col] ?? "";
  const values = [
    keep(0),
    safe(row.name),
    safe(row.bank),
    row.linkedin,
    safe(row.loc),
    row.email,
    keep(6),
    safe(row.hook),
    keep(8), // Chat Date: Hayden's
    row.dateSent ?? keep(9),
    row.followUp1 ?? keep(10),
    row.followUp2 ?? keep(11),
    keep(12),
    isNew ? safe(row.comment ?? "") : keep(13), // Comments: Hayden's once the row exists
    String(row.score),
    safe(row.role),
    safe(row.team),
    safe(row.hookDetails),
    safe(row.subject),
    safe(row.draft),
  ];
  const range = `${quote(TOOL_TAB)}!A${index + 1}:T${index + 1}`;
  await request({
    method: "PUT",
    url: `/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    data: { range, majorDimension: "ROWS", values: [values] },
  });
  cache = null; // the index now includes this row
  return index + 1;
}

/** m/d/yyyy in Pacific time, which Sheets reads as a date. */
export function sheetDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" });
}
