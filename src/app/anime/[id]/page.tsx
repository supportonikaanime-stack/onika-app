import Link from "next/link";
export default async function AnimePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,14}$/.test(id)) return <section className="panel"><h1>Некорректный ID аниме</h1></section>;
  return <><span className="eyebrow">Карточка аниме</span><h1>Аниме #{id}</h1><section className="panel"><p>Метаданные, сезоны, серии, отзывы и доступные релизы будут получены через серверный каталог.</p><Link className="button" href={`/watch/${id}`}>Перейти к просмотру</Link></section></>;
}