// Builds the "already contacted" index from every tab of Hayden's sheet and checks profiles
// against it. Pure functions only, so they're easy to test.

export type SheetTab = { title: string; rows: string[][] };

export type ContactedIndex = {
  slugs: Map<string, string>; // linkedin slug -> tab title
  emails: Map<string, string>; // lowercase email -> tab title
  names: Map<string, string>; // normalized "first last" -> tab title
  builtAt: number;
};

export type ContactedCheck = {
  status: "contacted" | "possible" | "new";
  reasons: string[];
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const LINKEDIN_RE = /linkedin\.com\/in\/([^/?#\s]+)/gi;

/** "https://www.linkedin.com/in/Lizzie-Ho/?x=1" -> "lizzie-ho" */
export function linkedinSlug(url: string): string | null {
  const m = /linkedin\.com\/in\/([^/?#\s]+)/i.exec(url);
  return m ? cleanSlug(m[1]) : null;
}

function cleanSlug(raw: string): string {
  let s = raw;
  try {
    s = decodeURIComponent(s);
  } catch {
    // keep the raw slug if it isn't valid URI encoding
  }
  return s.toLowerCase().replace(/[~/\s]+$/g, "");
}

/** Lowercase, strip accents, credentials ("CFA") and punctuation; keep first + last word. */
export function normalizeName(name: string): string | null {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)/g, " ")
    .split(",")[0]
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 || w === "")
    .filter(Boolean);
  if (cleaned.length < 2) return null;
  return `${cleaned[0]} ${cleaned[cleaned.length - 1]}`;
}

// A cell "looks like a name" if it's 2-4 words of letters, e.g. "Jake Henkle". This skips
// tags like "MB in Undergrad" only loosely, which is fine: name matches are just warnings.
function looksLikeName(cell: string): boolean {
  const words = cell.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && /^[A-Za-z .'-]+$/.test(cell.trim());
}

export function buildIndex(tabs: SheetTab[]): ContactedIndex {
  const index: ContactedIndex = { slugs: new Map(), emails: new Map(), names: new Map(), builtAt: Date.now() };
  for (const tab of tabs) {
    for (const row of tab.rows) {
      for (const raw of row) {
        const cell = String(raw ?? "");
        if (!cell) continue;
        for (const m of cell.matchAll(LINKEDIN_RE)) {
          const slug = cleanSlug(m[1]);
          if (!index.slugs.has(slug)) index.slugs.set(slug, tab.title);
        }
        for (const m of cell.matchAll(EMAIL_RE)) {
          const email = m[0].toLowerCase();
          if (!index.emails.has(email)) index.emails.set(email, tab.title);
        }
        if (looksLikeName(cell)) {
          const n = normalizeName(cell);
          if (n && !index.names.has(n)) index.names.set(n, tab.title);
        }
      }
    }
  }
  return index;
}

export function checkContacted(
  index: ContactedIndex,
  person: { url?: string; name?: string; email?: string },
): ContactedCheck {
  const reasons: string[] = [];
  let status: ContactedCheck["status"] = "new";

  const slug = person.url ? linkedinSlug(person.url) : null;
  if (slug && index.slugs.has(slug)) {
    status = "contacted";
    reasons.push(`LinkedIn profile is already on the "${index.slugs.get(slug)}" tab`);
  }
  const email = person.email?.toLowerCase();
  if (email && index.emails.has(email)) {
    status = "contacted";
    reasons.push(`${email} is already on the "${index.emails.get(email)}" tab`);
  }
  const name = person.name ? normalizeName(person.name) : null;
  if (name && index.names.has(name) && status !== "contacted") {
    status = "possible";
    reasons.push(`Someone named "${person.name}" is on the "${index.names.get(name)}" tab. Check it's not the same person`);
  }
  return { status, reasons };
}
