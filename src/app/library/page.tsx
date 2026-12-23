"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type AnimeCard = {
  title_ru?: string | null;
  title_en?: string | null;
  poster_path?: string | null;
  release_year?: number | null;
  rating?: number | string | null;
};
type Entry = { anime_id: string | number; status: string; rating: number | null; anime?: AnimeCard | null };
type ListResponse = { items?: Entry[]; nextOffset?: number | null };
const filters = [
  ["all", "Всё"],
  ["watching", "Смотрю"],
  ["planned", "В планах"],
  ["completed", "Просмотрено"],
  ["favorite", "Избранное"],
  ["dropped", "Брошено"]
] as const;

function animeId(value: string | number) {
  return String(value).replace(/^shikimori_/, "");
}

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
              {items.map((item) => {
                const id = animeId(item.anime_id);
                const title = item.anime?.title_ru || item.anime?.title_en || `Аниме #${id}`;
                const poster = item.anime?.poster_path;
                const safePoster = poster && /^https:\/\/[^^\s"'()]+$/i.test(poster) ? poster : null;
                return (
                  <li key={id}>
                    <Link className="library-entry" href={`/anime/${encodeURIComponent(id)}`}>
                      {safePoster ? <img src={safePoster} alt={`Постер: ${title}`} loading="lazy" /> : <span className="library-poster-placeholder" aria-hidden="true">◈</span>}
                      <span className="library-entry-copy">
                        <strong>{title}</strong>
                        {item.anime?.title_en && item.anime.title_en !== title && <small>{item.anime.title_en}</small>}
                        {item.anime?.release_year && <small>{item.anime.release_year}</small>}
                      </span>
                    </Link>
                    <span>{filters.find(([value]) => value === item.status)?.[1] ?? item.status}</span>
                    <span>{item.rating ? `Оценка: ${item.rating}` : "Без оценки"}</span>
                  </li>
                );
              })}
            </ul>
            {nextOffset !== null && <button className="button" disabled={loading} onClick={() => void load(status, nextOffset, true)}>{loading ? "Загрузка…" : "Показать ещё"}</button>}
          </section>}
    </>
  );
}
