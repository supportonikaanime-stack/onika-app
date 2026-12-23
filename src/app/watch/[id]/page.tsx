import Link from "next/link";
import { fetchAnimeDetail } from "@/lib/anime";
import { AnimePlayer } from "@/components/anime-player";

export default async function WatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,14}$/.test(id)) {
    return <section className="panel"><h1>Некорректный ID аниме</h1><Link href="/catalog">Вернуться в каталог</Link></section>;
  }

  try {
    const anime = await fetchAnimeDetail(id);
    const title = anime.title_ru || anime.title_en || `Аниме #${id}`;
    return (
      <>
        <Link className="back-link" href={`/anime/${id}`}>← К карточке аниме</Link>
        <h1 className="watch-title">{title}</h1>
        <AnimePlayer animeId={id} title={title} />
      </>
    );
  } catch {
    return <section className="panel"><h1>Не удалось загрузить аниме</h1><p>Попробуй открыть карточку из каталога позже.</p><Link className="button" href="/catalog">Каталог</Link></section>;
  }
}
