import { DEFAULT_HAYDEN, HaydenSchema } from "@/lib/hayden.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { getHayden, saveHayden } from "@/lib/store.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

// GET -> { hayden, defaults }
export async function GET(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  return json({ hayden: await getHayden(), defaults: DEFAULT_HAYDEN });
}

// PUT { hayden } -> { hayden }. Used for every score and draft from then on.
export async function PUT(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  const parsed = HaydenSchema.safeParse((await req.json().catch(() => null))?.hayden);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return json({ error: `Check "${first.path.join(".")}": ${first.message}`, details: parsed.error.issues }, 400);
  }
  const ids = parsed.data.hooks.map((h) => h.id);
  if (new Set(ids).size !== ids.length) return json({ error: "Two hooks have the same name" }, 400);
  try {
    await saveHayden(parsed.data);
    return json({ hayden: parsed.data });
  } catch (err) {
    return errorResponse(err);
  }
}
