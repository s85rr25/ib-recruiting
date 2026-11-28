"use client";

type View = "today" | "followups" | "all";

export default function TopBar(props: {
  active: View | "profile";
  onView?: (v: View) => void;
  today?: number;
  goal?: number;
  followUps?: number;
}) {
  const tab = (v: View, label: React.ReactNode) =>
    props.onView ? (
      <button className={props.active === v ? "on" : ""} onClick={() => props.onView!(v)}>
        {label}
      </button>
    ) : (
      <a href={`/?view=${v}`}>{label}</a>
    );
  const logout = async () => {
    await fetch("/api/logout", { method: "POST" });
    window.location.href = "/login";
  };
  const today = props.today ?? 0;
  const goal = props.goal ?? 50;

  return (
    <header className="top">
      <h1>Coffee Chat Sourcer</h1>
      <nav>
        {tab("today", "Today")}
        {tab("followups", <>Follow-ups{props.followUps ? <span className="count">{props.followUps}</span> : null}</>)}
        {tab("all", "Everyone")}
        <a href="/profile" className={props.active === "profile" ? "on" : ""}>
          My profile
        </a>
      </nav>
      <span className="spacer" />
      {props.today !== undefined && (
        <div className="progress">
          <strong>
            {today} / {goal}
          </strong>{" "}
          added today
          <div className="track">
            <div className="fill" style={{ width: `${Math.min(100, (today / goal) * 100)}%` }} />
          </div>
        </div>
      )}
      <button className="link" onClick={logout}>
        Log out
      </button>
    </header>
  );
}
