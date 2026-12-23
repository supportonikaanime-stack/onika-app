import { z } from "zod";

const animeDetailSchema = z.object({
  shikimori_id: z.union([z.number(), z.string()]),
  title_en: z.string().nullable().optional(),
  title_ru: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  rating: z.union([z.number(), z.string()]).nullable().optional(),
  episodes: z.number().nullable().optional(),
  release_year: z.number().nullable().optional(),
  status: z.string().nullable().optional(),
  genres: z.array(z.string()).optional(),
  screenshots: z.array(z.string()).optional(),
  poster_path: z.string().nullable().optional(),
  banner_path: z.string().nullable().optional()
}).passthrough();

export type AnimeDetail = z.infer<typeof animeDetailSchema>;

export async function fetchAnimeDetail(id: string): Promise<AnimeDetail> {
  if (!/^[1-9][0-9]{0,14}$/.test(id)) throw new Error("Invalid anime ID");
  const base = process.env.ONIKA_API_BASE_URL;
  if (!base) throw new Error("ONIKA_API_BASE_URL is not configured");

  const url = new URL(`/api/anime/${encodeURIComponent(id)}`, base);
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 300 },
    signal: AbortSignal.timeout(8000)
  });
  if (response.status === 404) throw new Error("Anime not found");
  if (!response.ok) throw new Error(`Anime API returned ${response.status}`);

  const parsed = animeDetailSchema.safeParse(await response.json());
  if (!parsed.success || String(parsed.data.shikimori_id) !== id) {
    throw new Error("Anime API returned an invalid response");
  }
  return parsed.data;
}
