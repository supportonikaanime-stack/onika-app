"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      setMessage(data.session
        ? "Аккаунт создан. Сейчас откроем профиль."
        : "Аккаунт создан. Проверь почту и подтверди адрес, затем войди.");
      if (data.session) window.location.assign("/profile");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось создать аккаунт");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel auth-panel">
      <span className="eyebrow">OnikaAnime ID</span>
      <h1>Регистрация</h1>
      <form onSubmit={submit}>
        <label className="form-field">Электронная почта
          <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="form-field">Пароль
          <input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button className="button" disabled={busy} type="submit">{busy ? "Создаём аккаунт…" : "Создать аккаунт"}</button>
      </form>
      {message && <p role="status">{message}</p>}
      <p>Уже есть аккаунт? <Link href="/login">Войти</Link></p>
    </section>
  );
}
