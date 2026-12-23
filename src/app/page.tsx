import Link from "next/link";
import { fetchCatalog, type CatalogAnime } from "@/lib/catalog";

export default async function HomePage() {
  let picks: CatalogAnime[] = [];
  let unavailable = false;
  try {
    picks = await fetchCatalog("api/animes?order=popularity&limit=8");
  } catch {
    unavailable = true;
  }

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Твоя история продолжается</span>
          <h1>Мир аниме<br />рядом с тобой</h1>
          <p>Открывай новые истории, собирай свою библиотеку и продолжай просмотр на любом устройстве.</p>
          <Link className="button" href="/catalog">Открыть каталог</Link>
        </div>
      </section>
      <div className="section-head"><h2>Популярное сегодня</h2><Link href="/catalog">Весь каталог →</Link></div>
      {unavailable ? (
        <section className="panel" role="status"><p>Каталог временно недоступен. Попробуй обновить страницу позже.</p></section>
      ) : picks.length === 0 ? (
        <section className="panel"><p>Пока нет доступных рекомендаций.</p></section>
      ) : (
        <section className="anime-grid" aria-label="Популярные аниме">
          {picks.map((anime) => {
            const id = String(anime.id);
            const title = anime.russian || anime.name || `Аниме #${id}`;
            const poster = anime.image?.original || anime.image?.preview;
            return (
              <Link className="anime-card" href={`/anime/${encodeURIComponent(id)}`} key={id}>
                <div className="poster" style={poster && /^https:\/\/[^\s"'()]+$/i.test(poster) ? { backgroundImage: `linear-gradient(0deg,rgba(5,9,17,.88),transparent 65%),url("${poster}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}>
                  <strong>{title}</strong>
                </div>
                <div className="card-meta"><strong>★ {anime.score || "—"}</strong><p>{anime.kind?.toUpperCase() || "АНИМЕ"}</p></div>
              </Link>
            );
          })}
        </section>
      )}
    </>
  );
}
