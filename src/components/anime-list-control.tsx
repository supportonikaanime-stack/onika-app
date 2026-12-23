"use client";

import { useEffect, useState } from "react";

const choices = [
  ["watching", "Смотрю"],
  ["planned", "В планах"],
  ["completed", "Просмотрено"],
  ["favorite", "Избранное"],
  ["dropped", "Брошено"]
] as const;
type Status = (typeof choices)[number][0];

export function AnimeListControl({ animeId }: { animeId: string }) {
  const [status, setStatus] = useState<Status | "">("");
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/my-list-entry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({ action: "get", animeId })
        });
        if (response.status === 401) return;
        if (!response.ok) throw new Error("Не удалось проверить библиотеку.");
        const data = await response.json() as { entry?: { status?: string } | null };
        if (data.entry && choices.some(([value]) => value === data.entry?.status)) {
          setStatus(data.entry.status as Status);
          setSaved(true);
        }
      } catch {
        if (!controller.signal.aborted) setMessage("Не удалось загрузить статус библиотеки.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [animeId]);

  async function save(nextStatus: Status) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/my-list-entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ action: saved ? "set" : "add", animeId, status: nextStatus })
      });
      if (response.status === 401) throw new Error("Войди в аккаунт, чтобы сохранять аниме.");
      if (response.status === 409) throw new Error("Список изменился. Обнови страницу и попробуй снова.");
      if (!response.ok) throw new Error("Не удалось сохранить статус.");
      setStatus(nextStatus);
      setSaved(true);
      setMessage("Сохранено в библиотеке.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Ошибка сохранения.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/my-list-entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ action: "remove", animeId })
      });
      if (response.status === 401) throw new Error("Войди в аккаунт, чтобы изменять библиотеку.");
      if (!response.ok) throw new Error("Не удалось удалить аниме из библиотеки.");
      setSaved(false);
      setStatus("");
      setMessage("Удалено из библиотеки.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Ошибка удаления.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="anime-list-control">
      <label className="form-field">
        Моя библиотека
        <select value={status} disabled={loading || busy} onChange={(event) => {
          const value = event.target.value as Status | "";
          if (value) void save(value);
        }}>
          <option value="">{loading ? "Проверяем…" : "Добавить в библиотеку"}</option>
          {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {saved && <button className="button button-secondary" type="button" disabled={busy} onClick={() => void remove()}>Убрать из библиотеки</button>}
      {busy && <span role="status">Сохраняем…</span>}
      {message && <p role="status" aria-live="polite">{message}</p>}
    </div>
  );
}
