import Link from "next/link";
import { fetchCatalog, type CatalogAnime } from "@/lib/catalog";

type SearchParams = Promise<{ q?: string; kind?: string; page?: string }>;

export default async function CatalogPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const kind = typeof params.kind === "string" && /^[a-z0-9_-]{1,20}$/i.test(params.kind) ? params.kind : "";
  const page = typeof params.page === "string" && /^[1-9][0-9]{0,2}$/.test(params.page) ? Number(params.page) : 1;
  const apiPath = `api/animes?order=popularity&limit=24&page=${page}${kind ? `&kind=${encodeURIComponent(kind)}` : ""}${query ? `&search=${encodeURIComponent(query)}` : ""}`;

  let animes: CatalogAnime[] = [];
  let error = "";
  try {
    animes = await fetchCatalog(apiPath);
  } catch {
    error = "Каталог временно недоступен. Попробуй обновить страницу чуть позже.";
  }

  return (
    <>
      <span className="eyebrow">Библиотека историй</span>
      <h1>Каталог аниме</h1>
      <form className="panel catalog-search" action="/catalog" method="get">
        <label className="form-field">Поиск по названию
          <input name="q" defaultValue={query} placeholder="Например, Фрирен" maxLength={80} />
        </label>
        <label className="form-field">Тип
          <select name="kind" defaultValue={kind}>
            <option value="">Все типы</option>
            <option value="tv">TV</option>
            <option value="movie">Фильмы</option>
            <option value="ova">OVA</option>
            <option value="ona">ONA</option>
            <option value="special">Спецвыпуски</option>
          </select>
        </label>
        <button className="button" type="submit">Найти</button>
      </form>
      <div className="section-head"><h2>{query ? `Результаты: ${query}` : "Популярное"}</h2><span>{animes.length} аниме</span></div>
      {error ? <section className="panel" role="status"><p>{error}</p></section> : animes.length === 0 ? <section className="panel"><p>Ничего не найдено. Измени запрос или фильтр.</p></section> : (
        <section className="anime-grid" aria-label="Каталог аниме">
          {animes.map((anime) => {
            const id = String(anime.id);
            const title = anime.russian || anime.name || `Аниме #${id}`;
            const candidatePoster = anime.image?.original || anime.image?.preview;
            const poster = candidatePoster && /^https:\/\/[^\s"'()]+$/i.test(candidatePoster) ? candidatePoster : undefined;
            return (
              <Link className="anime-card" href={`/anime/${encodeURIComponent(id)}`} key={id}>
                <div className="poster" style={poster ? { backgroundImage: `linear-gradient(0deg,rgba(5,9,17,.88),transparent 65%),url("${poster.replace(/["\\\\]/g, "")}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}>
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
