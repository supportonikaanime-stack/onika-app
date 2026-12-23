import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("get"), animeId: z.string().regex(/^[1-9][0-9]{0,14}$/) }).strict(),
  z.object({ action: z.literal("add"), animeId: z.string().regex(/^[1-9][0-9]{0,14}$/), status: z.enum(["watching", "planned", "completed", "favorite", "dropped"]) }).strict(),
  z.object({ action: z.literal("set"), animeId: z.string().regex(/^[1-9][0-9]{0,14}$/), status: z.enum(["watching", "planned", "completed", "favorite", "dropped"]) }).strict(),
  z.object({ action: z.literal("remove"), animeId: z.string().regex(/^[1-9][0-9]{0,14}$/) }).strict()
]);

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
  const parsed = schema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const base = process.env.ONIKA_API_BASE_URL;
  const webOrigin = process.env.ONIKA_WEB_ORIGIN;
  if (!base || !webOrigin) return NextResponse.json({ error: "service_unavailable" }, { status: 503 });

  try {
    const backendUrl = new URL(base);
    const origin = new URL(webOrigin);
    if (backendUrl.protocol !== "https:" || origin.protocol !== "https:" || origin.origin !== webOrigin) throw new Error();
    const supabase = await createSupabaseServerClient();
    const [{ data: userData, error: userError }, { data: sessionData }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.auth.getSession()
    ]);
    if (userError || !userData.user || !sessionData.session?.access_token) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { action, animeId } = parsed.data;
    const endpoint = action === "get" ? "my-list-entry" : "my-list-status";
    const body = action === "get" ? { animeId } : { ...parsed.data, animeId };
    const upstream = await fetch(new URL(`/api/personal/${endpoint}`, backendUrl), {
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
      body: JSON.stringify(body)
    });
    const payload: unknown = await upstream.json().catch(() => ({ error: "invalid_upstream_response" }));
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "list_service_unavailable" }, { status: 502 });
  }
}
