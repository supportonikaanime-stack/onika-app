import { z } from "zod";

const searchSchema = z.string().trim().max(80).catch("");

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const params = await searchParams;
  const query = searchSchema.parse(params.q ?? "");
  return (
    <>
      <span className="eyebrow">Библиотека историй</span>
      <h1>Каталог аниме</h1>
      <form className="panel" action="/catalog" method="get">
        <label className="form-field">Поиск по названию
          <input name="q" defaultValue={query} placeholder="Например, Фрирен" maxLength={80} />
        </label>
        <button className="button" type="submit">Найти</button>
      </form>
      <div className="section-head"><h2>{query ? `Результаты: ${query}` : "Исследуй новые миры"}</h2></div>
      <p>Подключение к проверенному серверному каталогу будет добавлено следующим этапом. Поиск уже принимает и ограничивает запрос безопасно.</p>
    </>
  );
}