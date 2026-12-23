import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchAnimeDetail } from "@/lib/anime";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  status: z.enum(["all", "watching", "planned", "completed", "favorite", "dropped"]).default("all"),
  offset: z.number().int().min(0).max(100000).default(0)
}).strict();

type ListEntry = { anime_id: string | number; status: string; rating: number | null };
async function enrichEntries(entries: ListEntry[]) {
  const results: Array<Awaited<ReturnType<typeof fetchAnimeDetail>> | null> = Array(entries.length).fill(null);
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const index = cursor++;
      if (index >= entries.length) return;
      const rawId = String(entries[index].anime_id).replace(/^shikimori_/, "");
      if (!/^[1-9][0-9]{0,14}$/.test(rawId)) continue;
      try {
        results[index] = await fetchAnimeDetail(rawId);
      } catch {
        results[index] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, entries.length) }, () => worker()));
  return entries.map((entry, index) => ({ ...entry, anime: results[index] }));
}

export async function POST(request: Request) {
  const requestOrigin = request.headers.get("origin");
  const configuredOrigin = process.env.ONIKA_WEB_ORIGIN;
  if (requestOrigin && configuredOrigin) {
    try {
      if (new URL(requestOrigin).origin !== new URL(configuredOrigin).origin) {
        return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
    }
  }
  const input = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const base = process.env.ONIKA_API_BASE_URL;
  const webOrigin = process.env.ONIKA_WEB_ORIGIN;
  if (!base || !webOrigin) return NextResponse.json({ error: "service_unavailable" }, { status: 503 });

  let backendUrl: URL;
  try {
    backendUrl = new URL(base);
    const origin = new URL(webOrigin);
    if (backendUrl.protocol !== "https:" || origin.protocol !== "https:" || origin.origin !== webOrigin) throw new Error();
  } catch {
    return NextResponse.json({ error: "service_unavailable" }, { status: 503 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    const [{ data: userData, error: userError }, { data: sessionData }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.auth.getSession()
    ]);
    if (userError || !userData.user || !sessionData.session?.access_token) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const upstream = await fetch(new URL("/api/personal/my-list", backendUrl), {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Origin: webOrigin,
        Authorization: `Bearer ${sessionData.session.access_token}`
      },
      body: JSON.stringify(parsed.data)
    });
    const payload: unknown = await upstream.json().catch(() => ({ error: "invalid_upstream_response" }));
    if (!upstream.ok) {
      return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
    }
    const responseSchema = z.object({
      items: z.array(z.object({
        anime_id: z.union([z.string(), z.number()]),
        status: z.string(),
        rating: z.number().nullable()
      })).max(51),
      nextOffset: z.number().int().nullable()
    });
    const validated = responseSchema.safeParse(payload);
    if (!validated.success) return NextResponse.json({ error: "invalid_upstream_response" }, { status: 502 });
    const items = await enrichEntries(validated.data.items.slice(0, 50));
    return NextResponse.json({ items, nextOffset: validated.data.nextOffset }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return NextResponse.json({ error: "library_service_unavailable" }, { status: 502 });
  }
}
