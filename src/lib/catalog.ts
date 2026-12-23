import { z } from "zod";

const animeSchema = z.object({
  id: z.union([z.number(), z.string()]),
  name: z.string().optional(),
  russian: z.string().optional(),
  score: z.union([z.string(), z.number()]).optional(),
  kind: z.string().optional(),
  aired_on: z.string().nullable().optional(),
  image: z.object({
    original: z.string().optional(),
    preview: z.string().optional(),
    x96: z.string().optional(),
    x48: z.string().optional()
  }).optional()
}).passthrough();

export type CatalogAnime = z.infer<typeof animeSchema>;

export async function fetchCatalog(path: string): Promise<CatalogAnime[]> {
  const base = process.env.ONIKA_API_BASE_URL;
  if (!base) throw new Error("ONIKA_API_BASE_URL is not configured");

  const normalized = path.replace(/^\/+/, "");
  if (!/^api\/animes(?:\?.*)?$/.test(normalized)) {
    throw new Error("Unsupported catalog path");
  }

  const baseUrl = new URL(base);
  if (baseUrl.protocol !== "https:") throw new Error("Catalog API must use HTTPS");
  const url = new URL(normalized, baseUrl.href.endsWith("/") ? baseUrl : new URL(baseUrl.href + "/"));
  if (url.origin !== baseUrl.origin) throw new Error("Invalid API origin");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 300 },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`Catalog API returned ${response.status}`);

  const payload: unknown = await response.json();
  const parsed = z.array(animeSchema).safeParse(payload);
  if (!parsed.success) throw new Error("Catalog API returned an invalid response");
  return parsed.data;
}
