import { useCallback, useEffect, useRef, useState } from "react";
import { addContact, analyze, ApiError, health, todayList, type Health } from "./api";
import { captureProfile } from "./extract";
import { DEFAULT_SETTINGS, getRecord, getSettings, linkedinSlug, saveRecord, saveSettings } from "./storage";
import type { Contacted, Entry, Profile, ProfileRecord, Score, Settings, TodayList } from "./types";

type View = "profile" | "today" | "settings";
type ActiveTab = { id: number; url?: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [view, setView] = useState<View>("profile");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [today, setToday] = useState<TodayList | null>(null);
  const [tab, setTab] = useState<ActiveTab | null>(null);

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      if (!s.apiToken) setView("settings");
    });
  }, []);

  // Today's list lives on the server (the dashboard). Refresh it now and then.
  const refreshToday = useCallback(async () => {
    if (!settings.apiToken) return;
    try {
      setToday(await todayList(settings));
    } catch {
      // the Profile and Settings views show connection errors
    }
  }, [settings]);
  useEffect(() => {
    void refreshToday();
    const t = setInterval(() => void refreshToday(), 30000);
    return () => clearInterval(t);
  }, [refreshToday]);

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

  const openDashboard = () => void chrome.tabs.create({ url: settings.serverUrl });
  const entries = today?.contacts ?? [];

  return (
    <div className="app">
      <nav className="tabs">
        <button className={view === "profile" ? "on" : ""} onClick={() => setView("profile")}>
          Profile
        </button>
        <button className={view === "today" ? "on" : ""} onClick={() => setView("today")}>
          Today <span className="count">{today ? `${today.today} / ${today.goal}` : "…"}</span>
        </button>
        <button className={view === "settings" ? "on" : ""} onClick={() => setView("settings")}>
          Settings
        </button>
      </nav>

      {view === "profile" && (
        <ProfileView settings={settings} tab={tab} entries={entries} onAdded={refreshToday} onOpenDashboard={openDashboard} />
      )}
      {view === "today" && <TodayView list={today} onOpenDashboard={openDashboard} />}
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
  onAdded: () => Promise<void>;
  onOpenDashboard: () => void;
}) {
  const { settings, tab } = props;
  const slug = linkedinSlug(tab?.url);
  const [record, setRecord] = useState<ProfileRecord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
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
          onStatus: setBusy,
          readShowAll: settings.readShowAll,
          cancelled: () => currentSlug.current !== slug,
        });
        if (linkedinSlug(profile.url) !== slug || currentSlug.current !== slug) return; // navigated away
        if (!hasExperience) {
          setIncomplete(profile);
          return;
        }
        await runAnalyze(profile, force);
      }),
    [tab, slug, guarded, runAnalyze, settings.readShowAll],
  );

  // Show the cached score for this profile, or score it automatically (once per profile).
  const autoScored = useRef<Set<string>>(new Set());
  useEffect(() => {
    setRecord(null);
    setError(null);
    setBusy(null);
    setAdded(null);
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
  };

  const add = () =>
    guarded(async () => {
      if (!record?.result.analysis || !shown) return;
      setBusy("Adding…");
      try {
        await addContact(settings, record.profile, record.result.analysis, shown);
        setAdded(slug);
        await props.onAdded();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const contacted = (e.data as { contacted?: Contacted }).contacted;
          if (contacted) setRecord({ ...record, result: { ...record.result, contacted } });
          throw new Error("Already contacted, so not added.");
        }
        throw e;
      }
    });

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
              <button className="primary" disabled={blocked || shown.notIb || Boolean(busy)} onClick={add}>
                Add to today
              </button>
            )}
            <button onClick={() => score(true)} disabled={Boolean(busy)}>
              Rescore
            </button>
          </div>

          {(entry || added === slug) && (
            <div className="banner note">
              <strong>On today&apos;s list{entry ? ` · ${STATUS_LABEL[entry.status]}` : ""}</strong>
              <div>On the dashboard, paste your email (or press Draft with Claude), then save it to your Gmail drafts from there.</div>
              <div className="row">
                <button className="primary" onClick={props.onOpenDashboard}>
                  Open dashboard
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<Entry["status"], string> = {
  new: "No email yet",
  drafting: "Drafting",
  ready: "To review",
  error: "Draft failed",
  queued: "Saving to Gmail",
  in_gmail: "In Gmail drafts",
  sent: "Sent",
  replied: "Replied",
};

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
  if (score.notIb || score.excluded) {
    return (
      <>
        <div className="banner bad">{score.notIb ? "Not currently an investment banker. Score 0." : `${score.excluded}.`}</div>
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

function TodayView(props: { list: TodayList | null; onOpenDashboard: () => void }) {
  const { list } = props;
  if (!list) return <p className="muted pad">Loading today&apos;s list…</p>;
  const inGmail = list.contacts.filter((e) => ["in_gmail", "sent", "replied"].includes(e.status)).length;

  return (
    <div className="pad">
      <div className="progress">
        <strong>
          {list.today} / {list.goal}
        </strong>{" "}
        added today · {inGmail} in Gmail
        <div className="track">
          <div className="fill" style={{ width: `${Math.min(100, (list.today / list.goal) * 100)}%` }} />
        </div>
      </div>
      <button className="primary" onClick={props.onOpenDashboard}>
        Open dashboard to review emails
      </button>
      {list.contacts.length === 0 && <p className="muted">Nobody added yet. Score a profile and press &quot;Add to today&quot;.</p>}
      <ul className="list">
        {list.contacts.map((e) => (
          <li key={e.slug}>
            <button className="item" onClick={() => chrome.tabs.update({ url: e.url })} title="Open their LinkedIn profile">
              <span className="badge">{e.score.total}</span>
              <span className="who">
                {e.name}
                <small>
                  {e.firm} · {e.title}
                </small>
              </span>
              <span className="state">{STATUS_LABEL[e.status]}</span>
            </button>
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
        placeholder="EXTENSION_TOKEN from the server"
        onChange={(e) => setForm({ ...form, apiToken: e.target.value })}
      />
      <label className="check">
        <input type="checkbox" checked={form.autoScore} onChange={(e) => setForm({ ...form, autoScore: e.target.checked })} />
        Score profiles automatically when I open them
      </label>
      <label className="check">
        <input type="checkbox" checked={form.readShowAll} onChange={(e) => setForm({ ...form, readShowAll: e.target.checked })} />
        Read &quot;Show all&quot; sections too (opens each in a background tab for a few seconds, then closes it)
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
          {check.storage && <li>Storage: {check.storage}</li>}
          <li>
            {check.sheet.ok ? "✓" : "✗"} Google Sheet{" "}
            {check.sheet.ok ? `(${check.sheet.contacts} LinkedIn profiles found)` : `: ${check.sheet.error}`}
          </li>
        </ul>
      )}
    </div>
  );
}
