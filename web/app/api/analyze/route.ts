import { analyzeProfile } from "@/lib/claude.ts";
import { checkDuplicate } from "@/lib/contacts.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { ProfileInputSchema } from "@/lib/schemas.ts";
import { scoreAnalysis } from "@/lib/scoring.ts";
import { getHayden, saveProfile } from "@/lib/store.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export function OPTIONS() {
  return preflight();
}

// POST { profile, force? } -> { contacted, analysis?, score? }
// People already on any tab of the sheet (or on the dashboard) are not sent to Claude unless force is true.
export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const parsed = ProfileInputSchema.safeParse(body?.profile);
  if (!parsed.success) return json({ error: "Invalid profile", details: parsed.error.issues }, 400);
  const profile = parsed.data;

  try {
    let contacted = await checkDuplicate({ url: profile.url, name: profile.name });
    if (contacted.status === "contacted" && !body?.force) return json({ contacted });

    const hayden = await getHayden();
    await saveProfile(profile);
    const { value: analysis, usage, model } = await analyzeProfile(profile, { hayden });
    // Re-check with the cleaner name and any email Claude found on the profile.
    if (contacted.status !== "contacted") {
      contacted = await checkDuplicate({ url: profile.url, name: analysis.full_name, email: analysis.contact_email || undefined });
    }
    return json({ contacted, analysis, score: scoreAnalysis(analysis, hayden), model, usage });
  } catch (err) {
    return errorResponse(err);
  }
}
