import Link from "next/link";
import { fetchCatalog, type CatalogAnime } from "@/lib/catalog";

function safeImage(value: string | undefined) {
  return value && /^https:\/\/[^\s"'()]+$/i.test(value) ? value : undefined;
}

export default async function HomePage() {
  let picks: CatalogAnime[] = [];
  let unavailable = false;
  try {
    picks = await fetchCatalog("api/animes?order=popularity&limit=8");
  } catch {
    unavailable = true;
  }
  const featured = picks[0];
  const featuredTitle = featured?.russian || featured?.name || "Истории, которые остаются с тобой";
  const featuredId = featured ? String(featured.id) : "";
  const featuredImage = safeImage(featured?.image?.original || featured?.image?.preview);

  return (
    <>
      <section className="hero hero-cinematic" style={featuredImage ? { backgroundImage: `linear-gradient(90deg,rgba(0,0,0,.96) 0%,rgba(0,0,0,.78) 44%,rgba(0,0,0,.12) 100%),linear-gradient(0deg,rgba(0,0,0,.45),transparent),url("${featuredImage}")` } : undefined}>
        <div className="hero-copy">
          <span className="eyebrow"><span aria-hidden="true">✦</span> ТВОЯ ВСЕЛЕННАЯ АНИМЕ</span>
          <h1>{featured ? featuredTitle : <>Открой свою<br />аниме-вселенную</>}</h1>
          <p>Новые миры, любимые герои и истории, к которым хочется возвращаться. Всё в одном месте.</p>
          <div className="hero-actions"><Link className="button" href={featuredId ? `/anime/${encodeURIComponent(featuredId)}` : "/catalog"}>Смотреть сейчас <span aria-hidden="true">↗</span></Link><Link className="button button-ghost" href="/catalog">Весь каталог</Link></div>
        </div>
        <div className="hero-caption"><span>ONIKA ANIME</span><span>ТВОЯ ИСТОРИЯ НАЧИНАЕТСЯ ЗДЕСЬ</span></div>
      </section>

      <div className="section-head"><div><span className="eyebrow">ВЫБОР РЕДАКЦИИ</span><h2>Рекомендуем посмотреть</h2></div><Link href="/catalog">Все аниме <span aria-hidden="true">↗</span></Link></div>
      {unavailable ? <section className="panel" role="status"><p>Рекомендации временно недоступны. Попробуй обновить страницу позже.</p></section> : picks.length === 0 ? <section className="panel"><p>Пока нет доступных рекомендаций.</p></section> : (
        <section className="featured-grid" aria-label="Рекомендованные аниме">
          {picks.slice(1, 5).map((anime, index) => {
            const id = String(anime.id);
            const title = anime.russian || anime.name || `Аниме #${id}`;
            const poster = safeImage(anime.image?.original || anime.image?.preview);
            return <Link className="featured-card" href={`/anime/${encodeURIComponent(id)}`} key={id}>
              <div className="featured-art" style={poster ? { backgroundImage: `linear-gradient(0deg,rgba(0,0,0,.9),rgba(0,0,0,.03) 75%),url("${poster}")` } : undefined}><span className="featured-number">0{index + 1}</span><span className="featured-open" aria-hidden="true">↗</span><div className="featured-copy"><span className="eyebrow">★ {anime.score || "—"} · {anime.kind?.toUpperCase() || "ANIME"}</span><strong>{title}</strong></div></div>
            </Link>;
          })}
        </section>
      )}
      <section className="home-bottom panel"><div><span className="eyebrow">ТВОЯ КОЛЛЕКЦИЯ</span><h2>Продолжай с того места, где остановился</h2><p>Сохраняй любимые сериалы и собирай личную библиотеку.</p></div><Link className="button button-ghost" href="/library">Моя библиотека ↗</Link></section>
    </>
  );
}
