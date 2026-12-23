import Link from "next/link";
import { fetchAnimeDetail } from "@/lib/anime";
import { AnimeListControl } from "@/components/anime-list-control";

export default async function AnimePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,14}$/.test(id)) {
    return <section className="panel"><h1>Некорректный ID аниме</h1></section>;
  }

  try {
    const anime = await fetchAnimeDetail(id);
    const title = anime.title_ru || anime.title_en || `Аниме #${id}`;
    const poster = anime.poster_path && /^https:\/\/[^\s"'()]+$/i.test(anime.poster_path)
      ? anime.poster_path
      : undefined;

    return (
      <section className="anime-detail panel">
        {poster && <img className="detail-poster" src={poster} alt={`Постер: ${title}`} />}
        <div>
          <span className="eyebrow">Карточка аниме</span>
          <h1>{title}</h1>
          {anime.title_en && <p>{anime.title_en}</p>}
          <div className="detail-facts">
            {anime.rating != null && <span>★ {anime.rating}</span>}
            {anime.release_year != null && <span>{anime.release_year}</span>}
            {anime.episodes != null && <span>{anime.episodes} серий</span>}
            {anime.status && <span>{anime.status}</span>}
          </div>
          {anime.genres?.length ? <p>{anime.genres.join(" · ")}</p> : null}
          {anime.description && <p>{anime.description}</p>}
          <div className="anime-actions"><Link className="button" href={`/watch/${id}`}>Смотреть</Link><AnimeListControl animeId={id} /></div>
        </div>
      </section>
    );
  } catch {
    return (
      <section className="panel">
        <h1>Не удалось загрузить аниме</h1>
        <p>Сервис каталога временно недоступен. Попробуй позже.</p>
        <Link className="button" href="/catalog">Вернуться в каталог</Link>
      </section>
    );
  }
}
