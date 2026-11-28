"use client";

import { useState } from "react";

export default function Login() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.ok) window.location.href = "/";
    else setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't log in");
  };

  return (
    <form className="login" onSubmit={submit}>
      <h2>Coffee Chat Sourcer</h2>
      <label htmlFor="pw">Password</label>
      <input id="pw" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p className="error">{error}</p>}
      <p>
        <button className="primary" type="submit">
          Log in
        </button>
      </p>
    </form>
  );
}
