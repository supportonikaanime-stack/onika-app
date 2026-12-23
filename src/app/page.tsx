import Link from "next/link";

const picks = [
  { title: "Магическая битва", subtitle: "Экшен · Сверхъестественное", rating: "8.9" },
  { title: "Соло Leveling", subtitle: "Экшен · Фэнтези", rating: "9.4" },
  { title: "Провожающая в последний путь Фрирен", subtitle: "Приключения · Фэнтези", rating: "9.3" },
  { title: "Стальной алхимик", subtitle: "Приключения · Драма", rating: "9.1" }
];

export default function HomePage() {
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
      <section className="anime-grid" aria-label="Популярные аниме">
        {picks.map((anime) => (
          <article className="anime-card" key={anime.title}>
            <div className="poster"><strong>{anime.title}</strong></div>
            <div className="card-meta"><strong>★ {anime.rating}</strong><p>{anime.subtitle}</p></div>
          </article>
        ))}
      </section>
    </>
  );
}