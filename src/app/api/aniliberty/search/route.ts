import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("query")?.trim() ?? "";
  if (!query || query.length > 256) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }

  const base = process.env.ONIKA_API_BASE_URL;
  if (!base) return NextResponse.json({ error: "service_unavailable" }, { status: 503 });

  try {
    const upstreamUrl = new URL("/api/aniliberty/search", base);
    upstreamUrl.searchParams.set("query", query);
    const upstream = await fetch(upstreamUrl, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7000)
    });
    const payload: unknown = await upstream.json().catch(() => ({ error: "invalid_upstream_response" }));
    return NextResponse.json(payload, {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return NextResponse.json({ error: "aniliberty_unavailable" }, { status: 502 });
  }
}
