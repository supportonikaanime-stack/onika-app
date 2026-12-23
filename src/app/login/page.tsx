"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      window.location.assign("/profile");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось выполнить вход");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" style={{ maxWidth: 480, margin: "40px auto" }}>
      <span className="eyebrow">OnikaAnime ID</span>
      <h1>Вход</h1>
      <form onSubmit={submit}>
        <label className="form-field">Электронная почта
          <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="form-field">Пароль
          <input type="password" autoComplete="current-password" required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button className="button" disabled={busy} type="submit">{busy ? "Входим…" : "Войти"}</button>
      </form>
      {message && <p role="alert">{message}</p>}
      <p>Нет аккаунта? <Link href="/register">Зарегистрироваться</Link></p>
    </section>
  );
}