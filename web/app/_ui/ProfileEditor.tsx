"use client";

import { useEffect, useState } from "react";
import { hookIdFor, type Hayden, type HookDef } from "@/lib/hayden.ts";
import { api, message } from "./api.ts";
import TopBar from "./TopBar.tsx";

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

// Hayden's own profile. Everything here feeds every score and draft from the moment he saves.
export default function ProfileEditor() {
  const [h, setH] = useState<Hayden | null>(null);
  const [defaults, setDefaults] = useState<Hayden | null>(null);
  const [background, setBackground] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<{ hayden: Hayden; defaults: Hayden }>("/api/hayden")
      .then((r) => {
        setH(r.hayden);
        setDefaults(r.defaults);
        setBackground(r.hayden.background.join("\n"));
      })
      .catch((e) => setStatus({ ok: false, text: message(e) }));
  }, []);

  if (!h) {
    return (
      <>
        <TopBar active="profile" />
        <p className="empty">{status?.text ?? "Loading…"}</p>
      </>
    );
  }

  const set = <K extends keyof Hayden>(k: K, v: Hayden[K]) => setH({ ...h, [k]: v });
  const setHook = (i: number, change: Partial<HookDef>) =>
    set("hooks", h.hooks.map((x, j) => (j === i ? { ...x, ...change } : x)));

  const save = async () => {
    setStatus(null);
    try {
      const hooks = h.hooks.map((x) => ({ ...x, id: x.id || hookIdFor(x.label) }));
      const r = await api<{ hayden: Hayden }>("/api/hayden", "PUT", { hayden: { ...h, hooks, background: lines(background) } });
      setH(r.hayden);
      setStatus({ ok: true, text: "Saved. New scores and drafts use this from now on. Rescore a profile to see the change." });
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    }
  };

  return (
    <>
      <TopBar active="profile" />
      <div className="form">
        <h2>My profile</h2>
        <p className="muted">
          Claude compares every banker against this to find what you have in common, and writes your side of the personal paragraph only from
          what&apos;s here. Be specific: &quot;Trumpet in the Cal marching band&quot; gives better emails than &quot;band&quot;.
        </p>

        <div className="row" style={{ alignItems: "start" }}>
          {(
            [
              ["name", "Name"],
              ["school", "School"],
              ["year", "Year"],
              ["major", "Major"],
            ] as const
          ).map(([k, label]) => (
            <div key={k} style={{ flex: 1, minWidth: 140 }}>
              <label>{label}</label>
              <input value={h[k]} onChange={(e) => set(k, e.target.value)} />
            </div>
          ))}
        </div>
        <label>Recruiting for</label>
        <input value={h.goal} onChange={(e) => set("goal", e.target.value)} />
        <label>Most interested in (comma separated)</label>
        <input
          value={h.interests.join(", ")}
          onChange={(e) => set("interests", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
        />
        <label>City you can meet in person (offered only to people working in the Bay Area)</label>
        <input value={h.inPersonCity} onChange={(e) => set("inPersonCity", e.target.value)} />

        <h3>About me (one fact per line)</h3>
        <textarea rows={10} value={background} onChange={(e) => setBackground(e.target.value)} />

        <h3>Hooks and points</h3>
        <p className="muted">
          What counts as something in common, and how many points a strong match is worth (0 to 30; medium matches get 60%, weak 30%). Hooks
          add up to at most 30 points.
        </p>
        <div className="hook-row muted" style={{ fontSize: 12, fontWeight: 600 }}>
          <span>Hook</span>
          <span>What counts</span>
          <span>Points</span>
          <span />
        </div>
        {h.hooks.map((x, i) => (
          <div key={i} className="hook-row">
            <input
              value={x.label}
              disabled={x.id === "other"}
              onChange={(e) => setHook(i, { label: e.target.value })}
            />
            <textarea rows={2} value={x.description} onChange={(e) => setHook(i, { description: e.target.value })} />
            <input
              type="number"
              min={0}
              max={30}
              value={x.weight}
              onChange={(e) => setHook(i, { weight: Math.min(30, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
            />
            {x.id === "other" ? <span /> : (
              <button className="link" onClick={() => set("hooks", h.hooks.filter((_, j) => j !== i))}>
                Remove
              </button>
            )}
          </div>
        ))}
        <button onClick={() => set("hooks", [...h.hooks.filter((x) => x.id !== "other"), { id: "", label: "", description: "", weight: 15 }, ...h.hooks.filter((x) => x.id === "other")])}>
          Add a hook
        </button>

        <h3>Email style</h3>
        <label>A real email you sent (Claude matches its voice)</label>
        <textarea rows={14} value={h.exampleEmail} onChange={(e) => set("exampleEmail", e.target.value)} />
        <label>Sign-off (added to the end of every email exactly as written)</label>
        <textarea rows={4} value={h.signOff} onChange={(e) => set("signOff", e.target.value)} />

        <h3>Pace</h3>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label>Daily goal</label>
            <input type="number" min={1} value={h.dailyGoal} onChange={(e) => set("dailyGoal", Math.max(1, Number(e.target.value) || 1))} />
          </div>
          <div style={{ flex: 1 }}>
            <label>1st follow-up, days after sending</label>
            <input
              type="number"
              min={1}
              value={h.followUpDays.first}
              onChange={(e) => set("followUpDays", { ...h.followUpDays, first: Math.max(1, Number(e.target.value) || 1) })}
            />
          </div>
          <div style={{ flex: 1 }}>
            <label>2nd follow-up, days after the 1st</label>
            <input
              type="number"
              min={1}
              value={h.followUpDays.second}
              onChange={(e) => set("followUpDays", { ...h.followUpDays, second: Math.max(1, Number(e.target.value) || 1) })}
            />
          </div>
        </div>

        <div className="row" style={{ margin: "24px 0 48px" }}>
          <button className="primary" onClick={save}>
            Save profile
          </button>
          {defaults && (
            <button
              onClick={() => {
                if (!confirm("Reset every field to the starting profile? Nothing is saved until you press Save.")) return;
                setH(defaults);
                setBackground(defaults.background.join("\n"));
              }}
            >
              Reset to starting profile
            </button>
          )}
          {status && <span className={status.ok ? "muted" : "error"}>{status.text}</span>}
        </div>
      </div>
    </>
  );
}
