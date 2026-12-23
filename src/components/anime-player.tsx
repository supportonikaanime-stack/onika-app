"use client";

import Hls from "hls.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Episode = { ordinal: string; title: string; streams: Array<{ url: string; label: string; hls: boolean }> };
type Release = { key: string; title: string };

function records(value: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 8 || !value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap((item) => records(item, depth + 1));
  const item = value as Record<string, unknown>;
  return [item, ...Object.values(item).flatMap((child) => records(child, depth + 1))];
}

function releaseList(payload: unknown): Release[] {
  return records(payload).filter((row) => row.id != null || row.alias != null || row.release_id != null)
    .map((row) => {
      const key = String(row.alias ?? row.id ?? row.release_id ?? row.code ?? "");
      const titleValue = row.name ?? row.title ?? row.name_english ?? row.alias ?? `Релиз ${key}`;
      const title = typeof titleValue === "string" ? titleValue : `Релиз ${key}`;
      return { key, title };
    }).filter((item) => /^[a-zA-Z0-9_-]{1,128}$/.test(item.key))
    .filter((item, index, all) => all.findIndex((other) => other.key === item.key) === index);
}

function episodesFrom(payload: unknown): Episode[] {
  const all = records(payload);
  const rows = all.filter((row) => row.ordinal != null || row.episode != null || row.hls_480 != null || row.hls_720 != null || row.hls_1080 != null || row.mp4 != null);
  const unique = new Map<string, Episode>();
  for (const row of rows) {
    const ordinal = String(row.ordinal ?? row.episode ?? row.number ?? "");
    if (!/^\d{1,6}(?:\.\d{1,6})?$/.test(ordinal)) continue;
    const streams = new Map<string, { url: string; label: string; hls: boolean }>();
    const visit = (value: unknown, path: string, depth: number) => {
      if (depth > 7 || !value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const name = path ? `${path}_${key}` : key;
        if (typeof child === "string") {
          if (/preview|thumbnail|poster|sprite|trailer|opening|ending/i.test(name)) continue;
          if (!/\.m3u8(?:[?#]|$)|\.mp4(?:[?#]|$)/i.test(child) && !/hls|m3u8|mp4/i.test(name)) continue;
          try {
            const url = new URL(child, "https://aniliberty.top/api/v1/");
            if (url.protocol !== "https:") continue;
            const hls = /m3u8|hls/i.test(name) || /\.m3u8(?:[?#]|$)/i.test(url.href);
            streams.set(url.href, { url: url.href, label: name.replaceAll("_", " "), hls });
          } catch { /* Invalid stream URLs are ignored. */ }
        } else visit(child, name, depth + 1);
      }
    };
    visit(row, "", 0);
    const title = typeof row.name === "string" ? row.name : typeof row.title === "string" ? row.title : `Серия ${ordinal}`;
    if (streams.size) unique.set(ordinal, { ordinal, title, streams: [...streams.values()] });
  }
  return [...unique.values()].sort((a, b) => Number(a.ordinal) - Number(b.ordinal));
}

async function api<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Сервис вернул HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export function AnimePlayer({ animeId, title }: { animeId: string; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [releaseKey, setReleaseKey] = useState("");
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [streamUrl, setStreamUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [accountReady, setAccountReady] = useState(false);
  const [savedProgress, setSavedProgress] = useState<Array<{ releaseKey: string; ordinal: string; position: number; done: boolean }>>([]);

  const selectedStream = useMemo(() => episode?.streams.find((stream) => stream.url === streamUrl), [episode, streamUrl]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/aniliberty/search?query=${encodeURIComponent(title)}`, { signal: controller.signal, headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(`AniLiberty: HTTP ${response.status}`);
        const payload: unknown = await response.json();
        const found = releaseList(payload);
        if (!found.length) throw new Error("Для этого аниме не найдено доступных релизов.");
        if (active) {
          setReleases(found);
          setReleaseKey(found[0].key);
        }
      } catch (reason) {
        if (active && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Не удалось найти озвучку");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; controller.abort(); };
  }, [title]);

  useEffect(() => {
    if (!releaseKey) return;
    let active = true;
    setBusy(true);
    setError("");
    setEpisodes([]);
    setEpisode(null);
    setStreamUrl("");
    void api<unknown>(`/api/aniliberty/release/${encodeURIComponent(releaseKey)}`)
      .then((payload) => {
        if (!active) return;
        const found = episodesFrom(payload);
        setEpisodes(found);
        if (!found.length) setError("В выбранном релизе нет доступных видеоисточников.");
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Не удалось загрузить серии"); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [releaseKey]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !streamUrl) return;
    hlsRef.current?.destroy();
    hlsRef.current = null;
    if (Hls.isSupported() && selectedStream?.hls) {
      const hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
      hlsRef.current = hls;
      hls.loadSource(streamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) setError("Не удалось воспроизвести поток. Попробуй другое качество или источник.");
      });
    } else {
      video.src = streamUrl;
      video.load();
    }
    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [streamUrl, selectedStream]);

  useEffect(() => {
    let active = true;
    void fetch("/api/player-progress", { cache: "no-store" }).then(async (response) => {
      if (response.status === 401) return;
      if (!response.ok) throw new Error("Progress unavailable");
      const data = await response.json() as { items?: Array<{ releaseKey?: unknown; ordinal?: unknown; position?: unknown; done?: unknown }> };
      if (active && Array.isArray(data.items)) {
        setAccountReady(true);
        setSavedProgress(data.items.flatMap((item) => {
          if (typeof item.releaseKey !== "string" || (typeof item.ordinal !== "string" && typeof item.ordinal !== "number") || typeof item.position !== "number" || !Number.isFinite(item.position)) return [];
          return [{ releaseKey: item.releaseKey, ordinal: String(item.ordinal), position: Math.max(0, item.position), done: item.done === true }];
        }));
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const saveProgress = useCallback(async (done = false) => {
    const video = videoRef.current;
    if (!video || !releaseKey || !episode || !Number.isFinite(video.currentTime)) return;
    const item = {
      animeId, shikimoriId: animeId, releaseKey, ordinal: episode.ordinal,
      updated: Date.now(), position: Math.max(0, video.currentTime),
      duration: Number.isFinite(video.duration) ? Math.max(0, video.duration) : 0,
      done, title
    };
    try {
      await fetch("/api/player-progress", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ items: [item] }),
        keepalive: true
      });
    } catch { /* The next playback event will retry the latest position. */ }
  }, [animeId, episode, releaseKey, title]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !accountReady) return;
    const onTime = () => {
      setPosition(video.currentTime || 0);
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
    };
    const onLoadedMetadata = () => {
      const saved = savedProgress.find((item) => item.releaseKey === releaseKey && item.ordinal === episode?.ordinal && !item.done);
      if (saved && saved.position > 5 && saved.position < (Number.isFinite(video.duration) ? video.duration - 10 : 86400)) {
        video.currentTime = saved.position;
      }
    };
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) onLoadedMetadata();
    const timer = window.setInterval(() => {
      if (!video.paused && !video.ended) void saveProgress();
    }, 10000);
    const onPause = () => { void saveProgress(); };
    const onEnded = () => { void saveProgress(true); };
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
    };
  }, [accountReady, episode?.ordinal, releaseKey, savedProgress, saveProgress]);

  return (
    <section className="player-panel panel">
      <div className="player-heading"><div><span className="eyebrow">OnikaAnime Player</span><h2>{title}</h2></div><span className="player-live">AniLiberty</span></div>
      {loading ? <p role="status">Ищем доступные озвучки…</p> : null}
      {!loading && releases.length > 0 && (
        <label className="form-field">Озвучка / релиз
          <select value={releaseKey} onChange={(event) => setReleaseKey(event.target.value)}>
            {releases.map((release) => <option value={release.key} key={release.key}>{release.title}</option>)}
          </select>
        </label>
      )}
      {busy && <p role="status">Загружаем серии…</p>}
      {episodes.length > 0 && (
        <div className="episode-picker">
          <label className="form-field">Серия
            <select value={episode?.ordinal ?? ""} onChange={(event) => {
              const selected = episodes.find((item) => item.ordinal === event.target.value) ?? null;
              setEpisode(selected);
              setStreamUrl(selected?.streams[0]?.url ?? "");
            }}>
              <option value="">Выбери серию</option>
              {episodes.map((item) => <option key={item.ordinal} value={item.ordinal}>{item.ordinal}. {item.title}</option>)}
            </select>
          </label>
        </div>
      )}
      {episode && episode.streams.length > 0 && (
        <label className="form-field">Качество / источник
          <select value={streamUrl} onChange={(event) => setStreamUrl(event.target.value)}>
            {episode.streams.map((stream) => <option key={stream.url} value={stream.url}>{stream.label}</option>)}
          </select>
        </label>
      )}
      {streamUrl ? (
        <div className="video-frame">
          <video ref={videoRef} controls playsInline preload="metadata" aria-label={`Просмотр: ${title}`} />
          <div className="video-progress"><span>{Math.floor(position / 60)}:{String(Math.floor(position % 60)).padStart(2, "0")}</span>{duration > 0 ? <span>{Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, "0")}</span> : null}</div>
        </div>
      ) : <div className="player-empty"><span aria-hidden="true">▶</span><p>Выбери озвучку и серию, чтобы начать просмотр.</p></div>}
      {error && <p className="player-error" role="alert">{error}</p>}
      {!accountReady && <p className="player-note">Войди в аккаунт, чтобы сохранять прогресс между устройствами.</p>}
    </section>
  );
}
