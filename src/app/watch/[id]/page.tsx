export default async function WatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,14}$/.test(id)) return <section className="panel"><h1>Некорректный ID аниме</h1></section>;
  return <><span className="eyebrow">OnikaAnime Player</span><h1>Просмотр #{id}</h1><section className="panel"><p>Плеер будет подключён к проверенному источнику релизов. Синхронизация прогресса будет вынесена в отдельный тестируемый модуль.</p></section></>;
}