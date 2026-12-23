import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  status: z.enum(["all", "watching", "planned", "completed", "favorite", "dropped"]).default("all"),
  offset: z.number().int().min(0).max(100000).default(0)
}).strict();

export async function POST(request: Request) {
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
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "library_service_unavailable" }, { status: 502 });
  }
}
