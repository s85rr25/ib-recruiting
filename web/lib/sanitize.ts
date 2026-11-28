// LinkedIn mixes in text about whoever is VIEWING the profile: "You both studied at…",
// mutual connections, "Get introduced". When Hayden browses from someone else's account (or
// even from his own), those lines describe the viewer, not the banker, and Claude must never
// turn them into a "shared" hook. Strip them before any model sees the page.
const VIEWER_LINE_PATTERNS = [
  /\byou both\b/i,
  /\bmutual connections?\b/i,
  /\bget introduced\b/i,
  /\bask your mutual\b/i,
  /\bmessage top connections\b/i,
  /^\s*highlights\s*$/i,
  // "Charlotte, Alexander and 83 other mutual connections" is caught above; this catches
  // "Jamie Rivera is a mutual connection" phrasing too.
  /\bis a mutual connection\b/i,
];

export function stripViewerLines(text: string): string {
  return text
    .split("\n")
    .filter((line) => !VIEWER_LINE_PATTERNS.some((re) => re.test(line)))
    .join("\n");
}
