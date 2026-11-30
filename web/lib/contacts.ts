// People Hayden added to the dashboard, and everything that happens to them afterwards:
// the draft, saving it to his Gmail drafts, sent and reply tracking, follow-ups, and the
// matching row on the Tool tab.
import { assembleEmail, draftEmail } from "./claude.ts";
import { checkContacted, linkedinSlug, type ContactedCheck } from "./contacted.ts";
import { dbGet, dbList, dbUpdate } from "./db.ts";
import { subjectFor, type Hayden } from "./hayden.ts";
import type { Analysis, ProfileInput } from "./schemas.ts";
import type { ScoreBreakdown } from "./scoring.ts";
import { getContactedIndex, sheetConfigured, sheetDate, TOOL_TAB, writeToolRow } from "./sheet.ts";
import { maxSimilarity, SIMILARITY_LIMIT } from "./similarity.ts";
import { recentPersonalParagraphs, saveDraft } from "./store.ts";

export type ContactStatus =
  | "new" // added, no email yet: Hayden pastes his own or asks Claude for a draft
  | "drafting" // Claude is writing a draft (older contacts only; drafting now happens on request)
  | "ready" // has an email, waiting for Hayden to review and save it to Gmail
  | "error" // drafting failed
  | "queued" // Hayden pressed "Save to Gmail drafts"; the Apps Script picks it up
  | "in_gmail" // sitting in his Gmail drafts, waiting for him to schedule it
  | "sent"
  | "replied";

export type FollowUp = {
  n: 1 | 2;
  dueAt: string;
  status: "scheduled" | "draft" | "queued" | "in_gmail" | "sent" | "cancelled";
  body?: string;
  draftId?: string;
  sentAt?: string;
  error?: string;
};

export type Contact = {
  slug: string;
  url: string;
  name: string;
  firstName: string;
  firm: string;
  title: string;
  team: string;
  city: string;
  email: string;
  score: ScoreBreakdown;
  scoreEdited: boolean;
  hook: string;
  hookDetails: string;
  day: string; // Pacific date he added them, YYYY-MM-DD
  addedAt: string;
  subject: string;
  body: string;
  similarity?: number;
  tooSimilar?: boolean;
  draftError?: string;
  status: ContactStatus;
  gmail: { draftId?: string; replaceDraftId?: string; threadId?: string; queuedAt?: string; createdAt?: string; error?: string };
  sentAt?: string;
  repliedAt?: string;
  followUps: FollowUp[];
  sheet: { row?: number; error?: string; syncedAt?: string };
  profile: ProfileInput;
  analysis: Analysis;
};

/** The dashboard's view of a contact: everything except the raw profile text. */
export function publicContact(c: Contact) {
  const { profile: _profile, ...rest } = c;
  return rest;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function pacificDay(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); // YYYY-MM-DD
}

export const getContact = (slug: string) => dbGet<Contact>("contacts", slug);
export const listContacts = () => dbList<Contact>("contacts");
export const updateContact = (slug: string, change: (c: Contact) => Contact) =>
  dbUpdate<Contact>("contacts", slug, (c) => (c ? change(c) : null));

/** The hook worth the most points, as the Tool tab's Hook / Hook details columns. */
export function topHook(analysis: Analysis, hayden: Hayden): { hook: string; hookDetails: string } {
  const factor = { strong: 1, medium: 0.6, weak: 0.3 } as const;
  const defs = new Map(hayden.hooks.map((h) => [h.id, h]));
  const ranked = [...analysis.hooks].sort(
    (a, b) => (defs.get(b.category)?.weight ?? 0) * factor[b.strength] - (defs.get(a.category)?.weight ?? 0) * factor[a.strength],
  );
  const best = ranked[0];
  if (!best) return { hook: "", hookDetails: analysis.professional_hook };
  return {
    hook: defs.get(best.category)?.label ?? best.label,
    hookDetails: ranked.map((h) => `${h.label} (${h.strength}): "${h.evidence}"`).join("; "),
  };
}

/** Is this person already somewhere: on any tab of the sheet, or on the dashboard? */
export async function checkDuplicate(
  person: { url: string; name?: string; email?: string },
  opts: { ignoreTool?: boolean } = {},
): Promise<ContactedCheck> {
  const slug = linkedinSlug(person.url);
  const existing = slug && !opts.ignoreTool ? await getContact(slug) : null;
  if (existing) {
    return { status: "contacted", reasons: [`Already on your dashboard (added ${existing.day})`] };
  }
  if (!sheetConfigured()) return { status: "new", reasons: ["Sheet not connected, so duplicates aren't checked"] };
  return checkContacted(await getContactedIndex(), person, { ignoreTabs: opts.ignoreTool ? [TOOL_TAB] : [] });
}

export function newContact(input: {
  profile: ProfileInput;
  analysis: Analysis;
  score: ScoreBreakdown;
  scoreEdited: boolean;
  hayden: Hayden;
}): Contact {
  const { profile, analysis, hayden } = input;
  const slug = linkedinSlug(profile.url)!;
  const now = new Date();
  return {
    slug,
    url: profile.url,
    name: analysis.full_name || profile.name,
    firstName: analysis.first_name,
    firm: analysis.firm,
    title: analysis.current_title,
    team: analysis.team,
    city: analysis.city,
    email: analysis.contact_email,
    score: input.score,
    scoreEdited: input.scoreEdited,
    ...topHook(analysis, hayden),
    day: pacificDay(now),
    addedAt: now.toISOString(),
    subject: subjectFor(analysis.firm),
    body: "",
    status: "new",
    gmail: {},
    followUps: [],
    sheet: {},
    profile,
    analysis,
  };
}

/** Writes the first email (or a redraft), making sure the personal paragraph is new. */
export async function writeDraft(
  c: Contact,
  hayden: Hayden,
  redraft: { instructions?: string; previousBody?: string } = {},
): Promise<Pick<Contact, "body" | "similarity" | "tooSimilar" | "draftError">> {
  const recent = await recentPersonalParagraphs(c.slug);
  let result = await draftEmail(c.profile, c.analysis, { hayden, ...redraft });
  let sim = maxSimilarity(result.value.personal_paragraph, recent);
  if (sim > SIMILARITY_LIMIT) {
    // Too close to an email already written for someone else: rewrite once, showing what to avoid.
    const similar = recent.filter((p) => maxSimilarity(result.value.personal_paragraph, [p]) > SIMILARITY_LIMIT);
    result = await draftEmail(c.profile, c.analysis, { hayden, ...redraft, avoid: similar.slice(0, 5) });
    sim = maxSimilarity(result.value.personal_paragraph, recent);
  }
  const body = assembleEmail(c.firstName, result.value, hayden.signOff);
  await saveDraft({ slug: c.slug, at: new Date().toISOString(), model: result.model, personal: result.value.personal_paragraph, body });
  return { body, similarity: Number(sim.toFixed(2)), tooSimilar: sim > SIMILARITY_LIMIT, draftError: undefined };
}

/** The status after the email text changes: "new" while it's empty, "ready" once there is one. */
export function statusForBody(status: ContactStatus, body: string): ContactStatus {
  const editable = status === "new" || status === "drafting" || status === "error" || status === "ready";
  if (!editable) return status;
  return body.trim() ? "ready" : "new";
}

const STATUS_NOTE: Record<ContactStatus, string> = {
  new: "",
  drafting: "Drafting",
  ready: "Draft ready",
  error: "Draft failed",
  queued: "Saving to Gmail drafts",
  in_gmail: "In Gmail drafts",
  sent: "Sent",
  replied: "Replied",
};

/** Mirrors the contact onto the Tool tab. Never throws: a sheet error is saved on the contact. */
export async function syncSheet(slug: string): Promise<void> {
  if (!sheetConfigured()) return;
  const c = await getContact(slug);
  if (!c) return;
  const fu = (n: 1 | 2) => {
    const f = c.followUps.find((x) => x.n === n);
    return f?.sentAt ? sheetDate(f.sentAt) : undefined;
  };
  let sheet: Contact["sheet"];
  try {
    const row = await writeToolRow({
      name: c.name,
      bank: c.firm,
      linkedin: c.url,
      loc: c.city,
      email: c.email,
      hook: c.hook,
      dateSent: c.sentAt ? sheetDate(c.sentAt) : undefined,
      followUp1: fu(1),
      followUp2: fu(2),
      comment: `Added by the tool ${sheetDate(c.addedAt)}`,
      score: c.score.total,
      role: c.title,
      team: c.team,
      hookDetails: c.hookDetails,
      subject: c.subject,
      draft: c.body || STATUS_NOTE[c.status],
    });
    sheet = { row, syncedAt: new Date().toISOString() };
  } catch (err) {
    console.error("Tool tab write failed:", err);
    sheet = { ...c.sheet, error: err instanceof Error ? err.message : String(err) };
  }
  await updateContact(slug, (cur) => ({ ...cur, sheet }));
}

// ---------- Gmail tracking ----------

/** What the Apps Script reports about one thread in Hayden's Gmail. */
export type ThreadStatus = {
  slug: string;
  threadId?: string;
  sentDates: string[]; // Hayden's sent messages in the thread, oldest first
  repliedAt?: string; // first message from anyone else
  draftExists?: boolean;
};

/** Updates sent / replied / follow-up state from the Apps Script's report. */
export function applyThreadStatus(c: Contact, s: ThreadStatus, hayden: Hayden): Contact {
  const next: Contact = { ...c, gmail: { ...c.gmail }, followUps: c.followUps.map((f) => ({ ...f })) };
  if (s.threadId) next.gmail.threadId = s.threadId;

  const [first, ...later] = s.sentDates;
  if (first && !next.sentAt) next.sentAt = first;
  if (next.sentAt && next.status !== "replied") next.status = "sent";

  // The 2nd and 3rd messages Hayden sent in the thread are the follow-ups.
  later.slice(0, 2).forEach((at, i) => {
    const n = (i + 1) as 1 | 2;
    const f = next.followUps.find((x) => x.n === n);
    if (f) Object.assign(f, { status: "sent", sentAt: f.sentAt ?? at });
    else next.followUps.push({ n, dueAt: at, status: "sent", sentAt: at });
  });

  if (s.repliedAt) {
    next.repliedAt ??= s.repliedAt;
    next.status = "replied";
    for (const f of next.followUps) if (f.status !== "sent") f.status = "cancelled";
    return next;
  }

  // Schedule the next follow-up once the previous message went out.
  if (next.sentAt) {
    const f1 = next.followUps.find((x) => x.n === 1);
    if (!f1) {
      next.followUps.push({ n: 1, dueAt: new Date(Date.parse(next.sentAt) + hayden.followUpDays.first * DAY_MS).toISOString(), status: "scheduled" });
    } else if (f1.status === "sent" && f1.sentAt && !next.followUps.some((x) => x.n === 2)) {
      next.followUps.push({ n: 2, dueAt: new Date(Date.parse(f1.sentAt) + hayden.followUpDays.second * DAY_MS).toISOString(), status: "scheduled" });
    }
  }
  return next;
}

/** Follow-ups that need Hayden: due and not yet written, or written and waiting for his approval. */
export function followUpsNeedingAttention(contacts: Contact[], now = Date.now()): { contact: Contact; followUp: FollowUp }[] {
  return contacts.flatMap((contact) =>
    contact.repliedAt
      ? []
      : contact.followUps
          .filter((f) => f.status === "draft" || (f.status === "scheduled" && Date.parse(f.dueAt) <= now))
          .map((followUp) => ({ contact, followUp })),
  );
}
