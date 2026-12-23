"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setSuccess(false);
    if (password !== confirmPassword) {
      setMessage("Пароли не совпадают.");
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) {
        if (error.message.toLowerCase().includes("already registered")) {
          throw new Error("Аккаунт с такой почтой уже существует. Попробуй войти.");
        }
        throw error;
      }
      if (data.session) {
        window.location.assign("/profile");
        return;
      }
      setSuccess(true);
      setMessage("Почти готово! Проверь почту и подтверди адрес, чтобы завершить регистрацию.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось создать аккаунт.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel auth-panel">
      <span className="eyebrow">OnikaAnime ID</span>
      <h1>Создать аккаунт</h1>
      <p>Сохраняй библиотеку и продолжай просмотр на разных устройствах.</p>
      <form onSubmit={submit}>
        <label className="form-field">Электронная почта
          <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="form-field">Пароль
          <input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label className="form-field">Повтори пароль
          <input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        </label>
        <button className="button" disabled={busy || success} type="submit">{busy ? "Создаём аккаунт…" : "Зарегистрироваться"}</button>
      </form>
      {message && <p role={success ? "status" : "alert"} aria-live="polite">{message}</p>}
      <p>Уже есть аккаунт? <Link href="/login">Войти</Link></p>
    </section>
  );
}
