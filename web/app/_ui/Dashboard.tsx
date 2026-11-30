"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Contact, ContactStatus, FollowUp } from "@/lib/contacts.ts";
import type { ScoreBreakdown } from "@/lib/scoring.ts";
import { api, message } from "./api.ts";
import TopBar from "./TopBar.tsx";

type C = Omit<Contact, "profile">;
type ListResponse = { day: string; goal: number; today: number; contacts: C[]; followUps: { slug: string; n: 1 | 2 }[] };
type View = "today" | "followups" | "all";

const STATUS: Record<ContactStatus, { label: string; tone: "" | "good" | "warn" | "bad" }> = {
  new: { label: "No email yet", tone: "" },
  drafting: { label: "Drafting", tone: "" },
  ready: { label: "To review", tone: "warn" },
  error: { label: "Draft failed", tone: "bad" },
  queued: { label: "Saving to Gmail", tone: "" },
  in_gmail: { label: "In Gmail drafts", tone: "good" },
  sent: { label: "Sent", tone: "good" },
  replied: { label: "Replied", tone: "good" },
};

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Dashboard() {
  const [view, setView] = useState<View>("today");
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("view");
    if (v === "followups" || v === "all") setView(v);
  }, []);
  const [day, setDay] = useState(todayIso());
  const [data, setData] = useState<ListResponse | null>(null);
  const [allContacts, setAllContacts] = useState<C[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, all] = await Promise.all([
        api<ListResponse>(`/api/contacts?day=${view === "today" ? day : "all"}`),
        api<ListResponse>("/api/contacts?day=all"),
      ]);
      setData(list);
      setAllContacts(all.contacts);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [view, day]);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh often while drafts are being written or saved to Gmail, otherwise every minute.
  const busy = allContacts.some((c) => c.status === "drafting" || c.status === "queued" || c.followUps.some((f) => f.status === "queued"));
  useEffect(() => {
    const t = setInterval(() => void load(), busy ? 4000 : 60000);
    return () => clearInterval(t);
  }, [busy, load]);

  const replace = (c: C | null | undefined) => {
    if (!c) return;
    setData((d) => d && { ...d, contacts: d.contacts.map((x) => (x.slug === c.slug ? c : x)) });
    setAllContacts((all) => all.map((x) => (x.slug === c.slug ? c : x)));
  };

  const contacts = data?.contacts ?? [];
  const current = allContacts.find((c) => c.slug === selected) ?? null;
  const followUps = useMemo(
    () =>
      (data?.followUps ?? [])
        .map(({ slug, n }) => {
          const c = allContacts.find((x) => x.slug === slug);
          const f = c?.followUps.find((x) => x.n === n);
          return c && f ? { contact: c, followUp: f } : null;
        })
        .filter((x): x is { contact: C; followUp: FollowUp } => x !== null),
    [data, allContacts],
  );

  const readyWithEmail = contacts.filter((c) => c.status === "ready" && EMAIL_RE.test(c.email) && c.body);
  const saveAllToGmail = async () => {
    if (!confirm(`Save ${readyWithEmail.length} drafts to your Gmail drafts? You'll still proofread and schedule each one in Gmail.`)) return;
    for (const c of readyWithEmail) {
      try {
        replace((await api<{ contact: C }>(`/api/contacts/${encodeURIComponent(c.slug)}/gmail`, "POST")).contact);
      } catch (e) {
        setError(`${c.name}: ${message(e)}`);
      }
    }
  };

  return (
    <>
      <TopBar
        active={view}
        onView={(v) => {
          setView(v);
          setSelected(null);
        }}
        today={data?.today ?? 0}
        goal={data?.goal ?? 50}
        followUps={followUps.length}
      />
      {error && <div className="banner bad" style={{ margin: 16 }}>{error}</div>}

      {view === "followups" ? (
        <FollowUps items={followUps} onChange={replace} />
      ) : (
        <div className="layout">
          <aside className="list">
            <div className="list-head">
              {view === "today" ? (
                <input type="date" value={day} max={todayIso()} onChange={(e) => setDay(e.target.value || todayIso())} />
              ) : (
                <strong>Everyone ({contacts.length})</strong>
              )}
              <span className="spacer" />
              {readyWithEmail.length > 1 && (
                <button onClick={saveAllToGmail} title="Each one still waits in Gmail drafts for you to proofread and schedule">
                  Save {readyWithEmail.length} to Gmail
                </button>
              )}
            </div>
            {contacts.length === 0 && (
              <p className="empty">
                {data ? "Nobody added yet. Score a LinkedIn profile in the side panel and press \"Add to today\"." : "Loading…"}
              </p>
            )}
            <ul>
              {contacts.map((c) => (
                <li key={c.slug}>
                  <button className={c.slug === selected ? "on" : ""} onClick={() => setSelected(c.slug)}>
                    <span className={`badge ${c.score.total >= 70 ? "high" : ""}`}>{c.score.total}</span>
                    <span className="who">
                      <div>{c.name}</div>
                      <small>
                        {c.firm} · {c.title}
                      </small>
                      <small>
                        {c.team} · {c.city}
                        {view === "all" ? ` · added ${c.day}` : ""}
                      </small>
                    </span>
                    <span className={`chip ${STATUS[c.status].tone}`}>{STATUS[c.status].label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <main>
            {current ? (
              <ContactDetail
                key={current.slug}
                contact={current}
                onChange={replace}
                onRemoved={() => {
                  setSelected(null);
                  void load();
                }}
              />
            ) : (
              <p className="empty">Pick someone on the left to review their email.</p>
            )}
          </main>
        </div>
      )}
    </>
  );
}

function ContactDetail({ contact: c, onChange, onRemoved }: { contact: C; onChange: (c: C) => void; onRemoved: () => void }) {
  const [email, setEmail] = useState(c.email);
  const [subject, setSubject] = useState(c.subject);
  const [body, setBody] = useState(c.body);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/contacts/${encodeURIComponent(c.slug)}`;

  // Pick up changes saved elsewhere (another tab, an older background draft), unless Hayden is mid-edit.
  const [synced, setSynced] = useState({ body: c.body, subject: c.subject, email: c.email });
  useEffect(() => {
    if (body === synced.body) setBody(c.body);
    if (subject === synced.subject) setSubject(c.subject);
    if (email === synced.email) setEmail(c.email);
    setSynced({ body: c.body, subject: c.subject, email: c.email });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.body, c.subject, c.email]);

  const dirty = body !== c.body || subject !== c.subject || email !== c.email;

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run("Saving…", async () => {
      onChange((await api<{ contact: C }>(path, "PATCH", { email, subject, body })).contact);
    });

  const redraft = () => {
    if (body.trim() && !confirm("This replaces the current email with a new Claude draft. Continue?")) return;
    void run(body.trim() ? "Redrafting…" : "Drafting…", async () => {
      const r = await api<{ contact: C }>(`${path}/redraft`, "POST", { instructions: note.trim() || undefined });
      setNote("");
      setBody(r.contact.body);
      onChange(r.contact);
    });
  };

  const toGmail = () =>
    run("Saving to Gmail…", async () => {
      if (dirty) await api(path, "PATCH", { email, subject, body });
      onChange((await api<{ contact: C }>(`${path}/gmail`, "POST")).contact);
    });

  const remove = () => {
    if (!confirm(`Remove ${c.name} from the dashboard? Their Tool tab row stays, so they still count as contacted.`)) return;
    void run("Removing…", async () => {
      await api(path, "DELETE");
      onRemoved();
    });
  };

  const locked = c.status === "sent" || c.status === "replied";
  const a = c.analysis;

  return (
    <div className="detail">
      <div className="row">
        <div>
          <h2>{c.name}</h2>
          <div className="muted">
            {c.title} · {c.firm} · {c.team} · {c.city}
          </div>
        </div>
        <span className="spacer" />
        <a href={c.url} target="_blank" rel="noreferrer">
          LinkedIn ↗
        </a>
      </div>

      <StatusBanner c={c} />

      <ScoreCard
        score={c.score}
        edited={c.scoreEdited}
        onSave={(score) =>
          run("Saving score…", async () => {
            onChange((await api<{ contact: C }>(path, "PATCH", { score })).contact);
          })
        }
      />

      {a.hooks.length > 0 && (
        <>
          <h3>Shared hooks</h3>
          <ul className="hooks">
            {a.hooks.map((h, i) => (
              <li key={i}>
                <strong>{h.label}</strong> <span className="chip">{h.strength}</span>
                <q>{h.evidence}</q>
              </li>
            ))}
          </ul>
        </>
      )}
      {a.conversation_details.length > 0 && (
        <>
          <h3>Worth asking about</h3>
          <ul className="hooks">
            {a.conversation_details.map((d, i) => (
              <li key={i}>
                <strong>{d.detail}</strong>
                <q>{d.evidence}</q>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Email</h3>
      {c.status === "drafting" && !c.body ? (
        <p className="muted">Claude is writing the draft…</p>
      ) : (
        <>
          {c.draftError && <div className="banner bad">Drafting failed: {c.draftError}</div>}
          {c.tooSimilar && (
            <div className="banner warn">The personal paragraph is close to one written for someone else. Make it more specific before saving.</div>
          )}
          <label htmlFor="to">To</label>
          <input id="to" value={email} disabled={locked} placeholder="Their work email" onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="subject">Subject</label>
          <input id="subject" value={subject} disabled={locked} onChange={(e) => setSubject(e.target.value)} />
          <label htmlFor="body">Body</label>
          <textarea
            id="body"
            rows={18}
            value={body}
            disabled={locked}
            placeholder={"Paste your email here, then press Save edits.\n\nOr press Draft with Claude below to have one written."}
            onChange={(e) => setBody(e.target.value)}
          />

          {!locked && (
            <>
              <div className="redraft">
                <input
                  value={note}
                  placeholder={body.trim() ? "Optional: what to change, e.g. shorter, ask about golf" : "Optional: what to focus on, e.g. ask about golf"}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && redraft()}
                />
                <button onClick={redraft} disabled={Boolean(busy)}>
                  {body.trim() ? "Redraft with Claude" : "Draft with Claude"}
                </button>
              </div>
              <div className="row" style={{ marginTop: 16 }}>
                <button
                  className="primary"
                  onClick={toGmail}
                  disabled={Boolean(busy) || !body.trim() || !EMAIL_RE.test(email.trim()) || c.status === "queued"}
                  title={EMAIL_RE.test(email.trim()) ? "" : "Add their email first"}
                >
                  {c.status === "in_gmail" ? "Replace Gmail draft" : "Save to Gmail drafts"}
                </button>
                <button onClick={save} disabled={Boolean(busy) || !dirty}>
                  Save edits
                </button>
                <span className="spacer" />
                <button className="danger" onClick={remove} disabled={Boolean(busy)}>
                  Remove
                </button>
              </div>
            </>
          )}
          {!EMAIL_RE.test(email.trim()) && !locked && <p className="muted">Add their email address to save this to Gmail.</p>}
        </>
      )}
      {busy && <p className="muted">{busy}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function StatusBanner({ c }: { c: C }) {
  const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  if (c.gmail.error) return <div className="banner bad">Gmail couldn&apos;t save this draft: {c.gmail.error}</div>;
  if (c.status === "queued") return <div className="banner">Waiting for the Gmail script to pick this up (it runs every few minutes)…</div>;
  if (c.status === "in_gmail")
    return (
      <div className="banner good">
        In your Gmail drafts. Open Gmail, proofread it, and schedule send. Edits made here only reach Gmail if you press &quot;Replace Gmail draft&quot;.
      </div>
    );
  if (c.status === "sent") {
    const next = c.followUps.find((f) => f.status === "scheduled");
    return (
      <div className="banner good">
        Sent {date(c.sentAt)}.{next ? ` Follow-up ${next.n} due ${date(next.dueAt)} if they don't reply.` : ""}
      </div>
    );
  }
  if (c.status === "replied") return <div className="banner good">They replied {date(c.repliedAt)}. No follow-ups will be suggested.</div>;
  return null;
}

const PARTS = [
  { key: "team", label: "Team", max: 30 },
  { key: "city", label: "City", max: 20 },
  { key: "seniority", label: "Seniority", max: 20 },
  { key: "hooks", label: "Hooks", max: 30 },
] as const;

function ScoreCard({ score, edited, onSave }: { score: ScoreBreakdown; edited: boolean; onSave: (s: ScoreBreakdown | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [parts, setParts] = useState({ team: score.team, city: score.city, seniority: score.seniority, hooks: score.hooks });
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(Number.isFinite(v) ? v : 0)));
  const sum = parts.team + parts.city + parts.seniority + parts.hooks;

  return (
    <div className="card">
      {(score.notIb || score.excluded) && !editing && (
        <div className="banner bad" style={{ marginTop: 0 }}>
          {score.notIb ? "Not currently an investment banker. Score 0." : `${score.excluded}.`}
        </div>
      )}
      <div className="score">
        <div className="total">{editing ? sum : score.total}</div>
        <div>
          {PARTS.map(({ key, label, max }) => (
            <div key={key} className="bar">
              <span>{label}</span>
              {editing ? (
                <input
                  type="number"
                  min={0}
                  max={max}
                  value={parts[key]}
                  onChange={(e) => setParts({ ...parts, [key]: clamp(Number(e.target.value), max) })}
                />
              ) : (
                <div className="track">
                  <div className="fill" style={{ width: `${(score[key] / max) * 100}%` }} />
                </div>
              )}
              <span className="num">
                {editing ? "" : score[key]}/{max}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {editing ? (
          <>
            <button
              className="primary"
              onClick={() => {
                onSave({ ...parts, total: sum, notIb: false });
                setEditing(false);
              }}
            >
              Save score
            </button>
            <button onClick={() => setEditing(false)}>Cancel</button>
          </>
        ) : (
          <>
            {edited && <span className="chip">Edited by you</span>}
            <button className="link" onClick={() => setEditing(true)}>
              Edit score
            </button>
            {edited && (
              <button className="link" onClick={() => onSave(null)}>
                Reset to automatic score
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FollowUps({ items, onChange }: { items: { contact: C; followUp: FollowUp }[]; onChange: (c: C) => void }) {
  if (items.length === 0) {
    return (
      <p className="empty">
        No follow-ups need you right now. When someone hasn&apos;t replied a week after your email went out, a follow-up shows up here for you
        to approve.
      </p>
    );
  }
  return (
    <div className="form" style={{ maxWidth: 860 }}>
      <p className="muted">
        Each follow-up is saved as a reply draft in the original Gmail thread only after you approve it. You still proofread and send it from
        Gmail.
      </p>
      {items.map(({ contact, followUp }) => (
        <FollowUpCard key={`${contact.slug}-${followUp.n}`} contact={contact} followUp={followUp} onChange={onChange} />
      ))}
    </div>
  );
}

function FollowUpCard({ contact: c, followUp: f, onChange }: { contact: C; followUp: FollowUp; onChange: (c: C) => void }) {
  const [body, setBody] = useState(f.body ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setBody(f.body ?? ""), [f.body]);
  const sentAt = f.n === 1 ? c.sentAt : c.followUps.find((x) => x.n === 1)?.sentAt;
  const days = sentAt ? Math.round((Date.now() - Date.parse(sentAt)) / 86_400_000) : null;

  const act = (action: "write" | "save" | "approve" | "skip", label: string) => async () => {
    if (action === "skip" && !confirm(`Skip follow-up ${f.n} for ${c.name}?`)) return;
    setBusy(label);
    setError(null);
    try {
      const r = await api<{ contact: C }>(`/api/contacts/${encodeURIComponent(c.slug)}/followup`, "POST", { n: f.n, action, body });
      onChange(r.contact);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card">
      <div className="row">
        <strong>{c.name}</strong>
        <span className="muted">
          {c.firm} · follow-up {f.n}
          {days !== null ? ` · last email ${days} days ago, no reply` : ""}
        </span>
        <span className="spacer" />
        <a href={c.url} target="_blank" rel="noreferrer">
          LinkedIn ↗
        </a>
      </div>
      {f.status === "scheduled" && !body ? (
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" onClick={act("write", "Writing…")} disabled={Boolean(busy)}>
            Write follow-up
          </button>
          <button onClick={act("skip", "Skipping…")} disabled={Boolean(busy)}>
            Don&apos;t follow up
          </button>
        </div>
      ) : (
        <>
          <textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} style={{ marginTop: 12 }} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" onClick={act("approve", "Approving…")} disabled={Boolean(busy) || !body.trim()}>
              Approve and save to Gmail drafts
            </button>
            <button onClick={act("save", "Saving…")} disabled={Boolean(busy) || body === (f.body ?? "")}>
              Save edits
            </button>
            <button onClick={act("write", "Rewriting…")} disabled={Boolean(busy)}>
              Rewrite
            </button>
            <span className="spacer" />
            <button onClick={act("skip", "Skipping…")} disabled={Boolean(busy)}>
              Don&apos;t follow up
            </button>
          </div>
        </>
      )}
      {f.error && <p className="error">Gmail: {f.error}</p>}
      {busy && <p className="muted">{busy}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
