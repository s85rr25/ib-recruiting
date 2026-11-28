import { useCallback, useEffect, useRef, useState } from "react";
import { analyze, ApiError, draft as requestDraft, health, type Health, type RedraftOptions } from "./api";
import { captureProfile } from "./extract";
import {
  DEFAULT_SETTINGS,
  getRecord,
  getSettings,
  getToday,
  linkedinSlug,
  saveEntries,
  saveRecord,
  saveSettings,
  upsertEntry,
} from "./storage";
import type { Contacted, Entry, Profile, ProfileRecord, Score, Settings } from "./types";

type View = "profile" | "today" | "settings";
type ActiveTab = { id: number; url?: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [view, setView] = useState<View>("profile");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [drafting, setDrafting] = useState<Set<string>>(new Set());

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      if (!s.apiToken) setView("settings");
    });
    getToday().then((t) => setEntries(t.entries));
  }, []);

  // Follow whichever tab is active, including LinkedIn's in-page navigation between profiles.
  useEffect(() => {
    const refresh = async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (t?.id !== undefined) setTab({ id: t.id, url: t.url });
    };
    const onActivated = () => void refresh();
    const onUpdated = (_id: number, info: { url?: string; status?: string }) => {
      if (info.url || info.status === "complete") void refresh();
    };
    void refresh();
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);

  const generateDraft = useCallback(
    async (slug: string, redraft: RedraftOptions = {}) => {
      const record = await getRecord(slug);
      if (!record?.result.analysis) return;
      setDrafting((d) => new Set(d).add(slug));
      let update: Partial<Entry>;
      try {
        update = {
          draft: await requestDraft(settings, record.profile, record.result.analysis, redraft),
          draftError: undefined,
        };
      } catch (e) {
        const contacted = e instanceof ApiError && e.status === 409;
        update = { draftError: contacted ? "Already in your sheet. Skip this person." : message(e) };
      }
      const current = (await getToday()).entries.find((x) => x.slug === slug);
      if (current) setEntries(await upsertEntry({ ...current, ...update }));
      setDrafting((d) => {
        const next = new Set(d);
        next.delete(slug);
        return next;
      });
    },
    [settings],
  );

  const updateEntry = async (entry: Entry) => setEntries(await upsertEntry(entry));
  const removeEntry = async (slug: string) => {
    const next = entries.filter((e) => e.slug !== slug);
    await saveEntries(next);
    setEntries(next);
  };

  return (
    <div className="app">
      <nav className="tabs">
        <button className={view === "profile" ? "on" : ""} onClick={() => setView("profile")}>
          Profile
        </button>
        <button className={view === "today" ? "on" : ""} onClick={() => setView("today")}>
          Today <span className="count">{entries.length} / {settings.dailyGoal}</span>
        </button>
        <button className={view === "settings" ? "on" : ""} onClick={() => setView("settings")}>
          Settings
        </button>
      </nav>

      {view === "profile" && (
        <ProfileView
          settings={settings}
          tab={tab}
          entries={entries}
          drafting={drafting}
          onAdd={async (entry) => {
            setEntries(await upsertEntry(entry));
            void generateDraft(entry.slug);
          }}
          onUpdate={updateEntry}
          onRegenerate={generateDraft}
        />
      )}
      {view === "today" && (
        <TodayView
          entries={entries}
          goal={settings.dailyGoal}
          drafting={drafting}
          onUpdate={updateEntry}
          onRegenerate={generateDraft}
          onRemove={removeEntry}
        />
      )}
      {view === "settings" && (
        <SettingsView
          settings={settings}
          onSave={async (s) => {
            await saveSettings(s);
            setSettings(s);
          }}
        />
      )}
    </div>
  );
}

function ProfileView(props: {
  settings: Settings;
  tab: ActiveTab | null;
  entries: Entry[];
  drafting: Set<string>;
  onAdd: (e: Entry) => void;
  onUpdate: (e: Entry) => void;
  onRegenerate: (slug: string, redraft?: RedraftOptions) => void;
}) {
  const { settings, tab } = props;
  const slug = linkedinSlug(tab?.url);
  const [record, setRecord] = useState<ProfileRecord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A capture that never showed the Experience section, held so Hayden can score it anyway.
  const [incomplete, setIncomplete] = useState<Profile | null>(null);
  const currentSlug = useRef<string | null>(null);
  currentSlug.current = slug;

  const runAnalyze = useCallback(
    async (profile: Profile, force: boolean) => {
      if (!slug) return;
      setIncomplete(null);
      setBusy("Scoring…");
      const result = await analyze(settings, profile, force);
      const rec: ProfileRecord = { slug, profile, result, scoredAt: new Date().toISOString() };
      await saveRecord(rec);
      if (currentSlug.current === slug) setRecord(rec);
    },
    [slug, settings],
  );

  const guarded = useCallback(
    async (work: () => Promise<void>) => {
      const mine = slug;
      setError(null);
      try {
        await work();
      } catch (e) {
        if (currentSlug.current === mine) setError(message(e));
      } finally {
        if (currentSlug.current === mine) setBusy(null);
      }
    },
    [slug],
  );

  const score = useCallback(
    (force = false) =>
      guarded(async () => {
        if (!tab || !slug) return;
        setBusy("Reading profile…");
        const { profile, hasExperience } = await captureProfile(tab.id, {
          onWaiting: (section) =>
            setBusy(
              section === "Experience"
                ? "Scroll down the profile a little so LinkedIn loads the Experience section…"
                : "Scroll a little further so LinkedIn loads Education (scoring anyway in a few seconds)…",
            ),
          cancelled: () => currentSlug.current !== slug,
        });
        if (linkedinSlug(profile.url) !== slug || currentSlug.current !== slug) return; // navigated away
        if (!hasExperience) {
          setIncomplete(profile);
          return;
        }
        await runAnalyze(profile, force);
      }),
    [tab, slug, guarded, runAnalyze],
  );

  // Show the cached score for this profile, or score it automatically (once per profile).
  const autoScored = useRef<Set<string>>(new Set());
  useEffect(() => {
    setRecord(null);
    setError(null);
    setBusy(null);
    setIncomplete(null);
    if (!slug) return;
    let cancelled = false;
    void getRecord(slug).then((rec) => {
      if (cancelled) return;
      if (rec) setRecord(rec);
      else if (settings.autoScore && settings.apiToken && !autoScored.current.has(slug)) {
        autoScored.current.add(slug);
        void score();
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rescore only when the profile changes
  }, [slug, settings.autoScore, settings.apiToken]);

  if (!slug) {
    return <p className="muted pad">Open someone&apos;s LinkedIn profile (linkedin.com/in/…) to score them.</p>;
  }

  const result = record?.result;
  const a = result?.analysis;
  const entry = props.entries.find((e) => e.slug === slug);
  const blocked = result?.contacted.status === "contacted";
  const shown = record?.override ?? result?.score;

  const saveOverride = async (override: Score | null) => {
    if (!record?.result.score) return;
    const rec: ProfileRecord = { ...record, override: override ?? undefined };
    await saveRecord(rec);
    setRecord(rec);
    if (entry) props.onUpdate({ ...entry, score: (override ?? record.result.score).total });
  };

  return (
    <div className="pad">
      {busy && <p className="muted">{busy}</p>}
      {error && <p className="error">{error}</p>}
      {incomplete && !busy && (
        <div className="banner warn">
          <strong>Experience section not loaded</strong>
          <div>LinkedIn only loads it once you scroll down. Without it the firm and team may be missing.</div>
          <div className="row">
            <button className="primary" onClick={() => score(true)}>
              I scrolled, try again
            </button>
            <button onClick={() => guarded(() => runAnalyze(incomplete, true))}>Score anyway</button>
          </div>
        </div>
      )}
      {!busy && !record && !incomplete && (
        <button className="primary" onClick={() => score()}>
          Score this profile
        </button>
      )}

      {result && <ContactedBanner contacted={result.contacted} />}

      {blocked && !a && (
        <button onClick={() => score(true)} disabled={Boolean(busy)}>
          Score anyway
        </button>
      )}

      {a && result?.score && shown && (
        <>
          <h2>{a.full_name}</h2>
          <p className="muted">
            {a.current_title} · {a.firm}
            <br />
            {a.team} · {a.city}
          </p>
          {a.contact_email && (
            <p className="email">
              Email on profile: <strong>{a.contact_email}</strong>{" "}
              <button className="link" onClick={() => navigator.clipboard.writeText(a.contact_email)}>
                Copy
              </button>
            </p>
          )}
          <ScoreCard score={shown} edited={Boolean(record?.override)} onSave={saveOverride} />

          <h3>Shared hooks</h3>
          {a.hooks.length === 0 && <p className="muted">None found.</p>}
          <ul className="hooks">
            {a.hooks.map((h, i) => (
              <li key={i}>
                <strong>{h.label}</strong> <span className={`tag ${h.strength}`}>{h.strength}</span>
                <q>{h.evidence}</q>
              </li>
            ))}
          </ul>

          {(a.conversation_details?.length ?? 0) > 0 && (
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

          <div className="row">
            {!entry && (
              <button
                className="primary"
                disabled={blocked || shown.notIb}
                onClick={() =>
                  props.onAdd({
                    slug,
                    url: record!.profile.url,
                    name: a.full_name,
                    firm: a.firm,
                    title: a.current_title,
                    email: a.contact_email || undefined,
                    score: shown.total,
                    addedAt: new Date().toISOString(),
                    sent: false,
                  })
                }
              >
                Add to today
              </button>
            )}
            <button onClick={() => score(true)} disabled={Boolean(busy)}>
              Rescore
            </button>
          </div>

          {entry && (
            <DraftEditor
              entry={entry}
              drafting={props.drafting.has(slug)}
              onChange={props.onUpdate}
              onRegenerate={(r) => props.onRegenerate(slug, r)}
            />
          )}
        </>
      )}
    </div>
  );
}

function ContactedBanner({ contacted }: { contacted: Contacted }) {
  if (contacted.status === "new" && contacted.reasons.length === 0) return null;
  const cls = contacted.status === "contacted" ? "banner bad" : contacted.status === "possible" ? "banner warn" : "banner note";
  const title =
    contacted.status === "contacted" ? "Already contacted" : contacted.status === "possible" ? "Possible duplicate" : "Note";
  return (
    <div className={cls}>
      <strong>{title}</strong>
      {contacted.reasons.map((r, i) => (
        <div key={i}>{r}</div>
      ))}
    </div>
  );
}

const SCORE_PARTS = [
  { key: "team", label: "Team", max: 30 },
  { key: "city", label: "City", max: 20 },
  { key: "seniority", label: "Seniority", max: 20 },
  { key: "hooks", label: "Hooks", max: 30 },
] as const;
type PartKey = (typeof SCORE_PARTS)[number]["key"];

const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(Number.isFinite(v) ? v : 0)));

function ScoreEditor({ score, onSave, onCancel }: { score: Score; onSave: (s: Score) => void; onCancel: () => void }) {
  const [parts, setParts] = useState<Record<PartKey, number>>({
    team: score.team,
    city: score.city,
    seniority: score.seniority,
    hooks: score.hooks,
  });
  // The total follows the parts until Hayden types his own.
  const [total, setTotal] = useState<number | null>(score.total === score.team + score.city + score.seniority + score.hooks ? null : score.total);
  const sum = parts.team + parts.city + parts.seniority + parts.hooks;

  return (
    <div className="score edit">
      <div className="bars">
        {SCORE_PARTS.map(({ key, label, max }) => (
          <label key={key} className="part">
            <span>{label}</span>
            <input
              type="number"
              min={0}
              max={max}
              value={parts[key]}
              onChange={(e) => setParts({ ...parts, [key]: clamp(Number(e.target.value), max) })}
            />
            <span className="num">/ {max}</span>
          </label>
        ))}
        <label className="part">
          <span>Total</span>
          <input
            type="number"
            min={0}
            max={100}
            value={total ?? sum}
            onChange={(e) => setTotal(clamp(Number(e.target.value), 100))}
          />
          <span className="num">{total === null ? "sum" : <button className="link" onClick={() => setTotal(null)}>use sum</button>}</span>
        </label>
        <div className="row">
          <button className="primary" onClick={() => onSave({ ...parts, total: total ?? sum, notIb: false })}>
            Save score
          </button>
          <button onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function ScoreCard({ score, edited, onSave }: { score: Score; edited: boolean; onSave: (s: Score | null) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <ScoreEditor
        score={score}
        onCancel={() => setEditing(false)}
        onSave={(s) => {
          onSave(s);
          setEditing(false);
        }}
      />
    );
  }
  const controls = (
    <div className="score-controls">
      {edited && <span className="tag">Edited by you</span>}
      <button className="link" onClick={() => setEditing(true)}>
        Edit score
      </button>
      {edited && (
        <button className="link" onClick={() => onSave(null)}>
          Reset to Claude&apos;s score
        </button>
      )}
    </div>
  );
  if (score.notIb) {
    return (
      <>
        <div className="banner bad">Not currently an investment banker. Score 0.</div>
        {controls}
      </>
    );
  }
  const rows: [string, number, number][] = SCORE_PARTS.map(({ key, label, max }) => [label, score[key], max]);
  return (
    <>
    {controls}
    <div className="score">
      <div className="total">{score.total}</div>
      <div className="bars">
        {rows.map(([label, v, max]) => (
          <div key={label} className="bar">
            <span>{label}</span>
            <div className="track">
              <div className="fill" style={{ width: `${(v / max) * 100}%` }} />
            </div>
            <span className="num">
              {v}/{max}
            </span>
          </div>
        ))}
      </div>
    </div>
    </>
  );
}

function DraftEditor(props: {
  entry: Entry;
  drafting: boolean;
  onChange: (e: Entry) => void;
  onRegenerate: (redraft?: RedraftOptions) => void;
}) {
  const { entry } = props;
  const [subject, setSubject] = useState(entry.draft?.subject ?? "");
  const [body, setBody] = useState(entry.draft?.body ?? "");
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const redraft = () => {
    const edited = entry.draft && entry.draft.body !== body;
    if (edited && !confirm("Redrafting replaces your edits to this email. Continue?")) return;
    props.onRegenerate({ instructions: note.trim() || undefined, previousBody: body || entry.draft?.body });
    setNote("");
  };

  useEffect(() => {
    setSubject(entry.draft?.subject ?? "");
    setBody(entry.draft?.body ?? "");
  }, [entry.draft]);

  const save = () => {
    if (entry.draft && (subject !== entry.draft.subject || body !== entry.draft.body)) {
      props.onChange({ ...entry, draft: { ...entry.draft, subject, body } });
    }
  };
  const copy = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  };

  if (props.drafting) return <p className="muted">Drafting email…</p>;
  if (entry.draftError) {
    return (
      <div className="draft">
        <p className="error">{entry.draftError}</p>
        <button onClick={() => props.onRegenerate()}>Try again</button>
      </div>
    );
  }
  if (!entry.draft) return <button onClick={() => props.onRegenerate()}>Draft email</button>;

  return (
    <div className="draft">
      <div className="redraft">
        <input
          value={note}
          placeholder="Optional: what to change, e.g. shorter, ask about golf"
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && redraft()}
        />
        <button onClick={redraft}>Redraft</button>
      </div>
      {entry.draft.tooSimilar && (
        <div className="banner warn">This personal paragraph is close to one you already sent. Edit it before sending.</div>
      )}
      {entry.email && (
        <>
          <label>To</label>
          <div className="row tight">
            <input value={entry.email} readOnly />
            <button onClick={() => copy("to", entry.email!)}>{copied === "to" ? "Copied" : "Copy"}</button>
          </div>
        </>
      )}
      <label>Subject</label>
      <input value={subject} onChange={(e) => setSubject(e.target.value)} onBlur={save} />
      <label>Email</label>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} onBlur={save} rows={18} />
      <div className="row">
        <button onClick={() => copy("subject", subject)}>{copied === "subject" ? "Copied" : "Copy subject"}</button>
        <button onClick={() => copy("body", body)}>{copied === "body" ? "Copied" : "Copy email"}</button>
      </div>
      <label className="check">
        <input type="checkbox" checked={entry.sent} onChange={(e) => props.onChange({ ...entry, sent: e.target.checked })} />
        Scheduled in Gmail
      </label>
    </div>
  );
}

function TodayView(props: {
  entries: Entry[];
  goal: number;
  drafting: Set<string>;
  onUpdate: (e: Entry) => void;
  onRegenerate: (slug: string, redraft?: RedraftOptions) => void;
  onRemove: (slug: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...props.entries].sort((a, b) => b.score - a.score);
  const sent = props.entries.filter((e) => e.sent).length;

  return (
    <div className="pad">
      <div className="progress">
        <strong>
          {props.entries.length} / {props.goal}
        </strong>{" "}
        added today · {sent} scheduled
        <div className="track">
          <div className="fill" style={{ width: `${Math.min(100, (props.entries.length / props.goal) * 100)}%` }} />
        </div>
      </div>
      {sorted.length === 0 && <p className="muted">Nobody added yet. Score a profile and press &quot;Add to today&quot;.</p>}
      <ul className="list">
        {sorted.map((e) => (
          <li key={e.slug}>
            <button className="item" onClick={() => setOpen(open === e.slug ? null : e.slug)}>
              <span className="badge">{e.score}</span>
              <span className="who">
                {e.name}
                <small>
                  {e.firm} · {e.title}
                </small>
              </span>
              <span className="state">
                {e.sent ? "Scheduled" : props.drafting.has(e.slug) ? "Drafting" : e.draftError ? "Error" : e.draft ? "Drafted" : ""}
              </span>
            </button>
            {open === e.slug && (
              <div className="expand">
                <div className="row">
                  <button onClick={() => chrome.tabs.update({ url: e.url })}>Open profile</button>
                  <button onClick={() => props.onRemove(e.slug)}>Remove</button>
                </div>
                <DraftEditor
                  entry={e}
                  drafting={props.drafting.has(e.slug)}
                  onChange={props.onUpdate}
                  onRegenerate={(r) => props.onRegenerate(e.slug, r)}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SettingsView({ settings, onSave }: { settings: Settings; onSave: (s: Settings) => Promise<void> }) {
  const [form, setForm] = useState(settings);
  const [status, setStatus] = useState<string | null>(null);
  const [check, setCheck] = useState<Health | null>(null);

  useEffect(() => setForm(settings), [settings]);

  const save = async () => {
    setStatus(null);
    setCheck(null);
    try {
      const origin = new URL(form.serverUrl).origin;
      if (!origin.startsWith("http://localhost")) {
        // Deployed servers need an extra host permission, granted from this click.
        const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
        if (!granted) throw new Error(`Chrome didn't allow access to ${origin}`);
      }
      await onSave(form);
      const h = await health(form);
      setCheck(h);
      setStatus("Saved and connected.");
    } catch (e) {
      setStatus(message(e));
    }
  };

  return (
    <div className="pad form">
      <label>Server URL</label>
      <input value={form.serverUrl} onChange={(e) => setForm({ ...form, serverUrl: e.target.value })} />
      <label>API token</label>
      <input
        type="password"
        value={form.apiToken}
        placeholder="EXTENSION_TOKEN from web/.env.local"
        onChange={(e) => setForm({ ...form, apiToken: e.target.value })}
      />
      <label>Daily goal</label>
      <input
        type="number"
        min={1}
        value={form.dailyGoal}
        onChange={(e) => setForm({ ...form, dailyGoal: Math.max(1, Number(e.target.value) || 1) })}
      />
      <label className="check">
        <input type="checkbox" checked={form.autoScore} onChange={(e) => setForm({ ...form, autoScore: e.target.checked })} />
        Score profiles automatically when I open them
      </label>
      <button className="primary" onClick={save}>
        Save and test connection
      </button>
      {status && <p className={check ? "muted" : "error"}>{status}</p>}
      {check && (
        <ul className="checks">
          <li>{check.claudeKey ? "✓" : "✗"} Claude API key</li>
          <li>Scoring model: {check.models?.analyze}</li>
          <li>Drafting model: {check.models?.draft}</li>
          <li>
            {check.sheet.ok ? "✓" : "✗"} Google Sheet{" "}
            {check.sheet.ok ? `(${check.sheet.contacts} LinkedIn profiles found)` : `: ${check.sheet.error}`}
          </li>
        </ul>
      )}
    </div>
  );
}
