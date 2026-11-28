import { ANALYZE_MODEL, DRAFT_MODEL } from "@/lib/claude.ts";
import { storageLabel } from "@/lib/db.ts";
import { json, preflight, requireToken } from "@/lib/http.ts";
import { getContactedIndex, sheetConfigured } from "@/lib/sheet.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

// GET -> what's configured, and whether the sheet can be read. The extension's settings
// screen calls this to test the connection.
export async function GET(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  let sheet: { ok: boolean; contacts?: number; error?: string } = { ok: false, error: "Not configured" };
  if (sheetConfigured()) {
    try {
      const index = await getContactedIndex(true);
      sheet = { ok: true, contacts: index.slugs.size };
    } catch (err) {
      sheet = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return json({
    ok: true,
    models: { analyze: ANALYZE_MODEL, draft: DRAFT_MODEL },
    claudeKey: Boolean(process.env.ANTHROPIC_API_KEY),
    storage: storageLabel(),
    sheet,
  });
}
