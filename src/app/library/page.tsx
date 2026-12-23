"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Entry = { anime_id: string | number; status: string; rating: number | null };
type ListResponse = { items?: Entry[]; nextOffset?: number | null };
const filters = [
  ["all", "Всё"],
  ["watching", "Смотрю"],
  ["planned", "В планах"],
  ["completed", "Просмотрено"],
  ["favorite", "Избранное"],
  ["dropped", "Брошено"]
] as const;

export default function LibraryPage() {
  const [status, setStatus] = useState<(typeof filters)[number][0]>("all");
  const [items, setItems] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [nextOffset, setNextOffset] = useState<number | null>(null);

  const load = useCallback(async (selected: typeof status, offset: number, append: boolean, signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/my-list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal,
        body: JSON.stringify({ status: selected, offset })
      });
      if (response.status === 401) throw new Error("Войди в аккаунт, чтобы открыть свою библиотеку.");
      if (!response.ok) throw new Error("Не удалось загрузить библиотеку. Попробуй ещё раз.");
      const data = await response.json() as ListResponse;
      if (!Array.isArray(data.items)) throw new Error("Сервер вернул некорректный ответ.");
      setItems(current => append ? [...current, ...data.items!] : data.items!);
      setNextOffset(typeof data.nextOffset === "number" ? data.nextOffset : null);
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error ? cause.message : "Ошибка загрузки библиотеки");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(status, 0, false, controller.signal);
    return () => controller.abort();
  }, [load, status]);

  return (
    <>
      <span className="eyebrow">Твоя коллекция</span>
      <h1>Библиотека</h1>
      <div className="filter-row" role="group" aria-label="Фильтр библиотеки">
        {filters.map(([value, label]) => (
          <button key={value} type="button" className={status === value ? "button" : "button button-secondary"}
            aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</button>
        ))}
      </div>
      {error ? <section className="panel" role="alert"><p>{error}</p><button className="button" onClick={() => void load(status, 0, false)}>Повторить</button></section>
        : loading && items.length === 0 ? <section className="panel" role="status"><p>Загружаем библиотеку…</p></section>
        : items.length === 0 ? <section className="panel"><h2>Здесь пока пусто</h2><p>Добавляй аниме в список из каталога.</p><Link className="button" href="/catalog">Открыть каталог</Link></section>
        : <section className="panel">
            <ul className="library-list">
              {items.map((item, index) => (
                <li key={String(item.anime_id)}>
                  <Link href={`/anime/${encodeURIComponent(String(item.anime_id).replace(/^shikimori_/, ""))}`}>Аниме #{String(item.anime_id).replace(/^shikimori_/, "")}</Link>
                  <span>{filters.find(([value]) => value === item.status)?.[1] ?? item.status}</span>
                  <span>{item.rating ? `Оценка: ${item.rating}` : "Без оценки"}</span>
                </li>
              ))}
            </ul>
            {nextOffset !== null && <button className="button" disabled={loading} onClick={() => void load(status, nextOffset, true)}>{loading ? "Загрузка…" : "Показать ещё"}</button>}
          </section>}
    </>
  );
}
