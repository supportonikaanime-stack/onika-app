import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const progressItem = z.object({
  animeId: z.union([z.string(), z.number()]),
  shikimoriId: z.union([z.string(), z.number()]).optional(),
  releaseKey: z.string().regex(/^[a-zA-Z0-9_.-]{1,180}$/),
  ordinal: z.union([z.string(), z.number()]),
  updated: z.number().int().positive().safe(),
  position: z.number().finite().min(0).max(86400),
  duration: z.number().finite().min(0).max(86400),
  done: z.boolean(),
  title: z.string().max(240).optional(),
  releaseId: z.string().regex(/^[1-9][0-9]{0,14}$/).optional(),
  poster: z.string().url().max(600).optional(),
  episodeImage: z.string().url().max(600).optional(),
  kind: z.string().max(32).optional(),
  status: z.string().max(32).optional(),
  total: z.number().int().positive().max(100000).nullable().optional()
}).strict();

const saveSchema = z.object({ items: z.array(progressItem).min(1).max(12) }).strict();

async function authenticatedRequest(path: string, method: "POST", body: unknown) {
  const base = process.env.ONIKA_API_BASE_URL;
  const webOrigin = process.env.ONIKA_WEB_ORIGIN;
  if (!base || !webOrigin) {
    return NextResponse.json({ error: "service_unavailable" }, { status: 503 });
  }

  let backendUrl: URL;
  let allowedOrigin: string;
  try {
    backendUrl = new URL(base);
    allowedOrigin = new URL(webOrigin).origin;
    if (backendUrl.protocol !== "https:" || allowedOrigin !== webOrigin || new URL(webOrigin).protocol !== "https:") {
      throw new Error("Invalid service origin configuration");
    }
  } catch {
    return NextResponse.json({ error: "service_unavailable" }, { status: 503 });
  }

  const supabase = await createSupabaseServerClient();
  const [{ data: userData, error: userError }, { data: sessionData }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.auth.getSession()
  ]);
  if (userError || !userData.user || !sessionData.session?.access_token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(path, backendUrl);
  if (url.origin !== backendUrl.origin) {
    return NextResponse.json({ error: "service_unavailable" }, { status: 503 });
  }

  try {
    const upstream = await fetch(url, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Origin: allowedOrigin,
        Authorization: `Bearer ${sessionData.session.access_token}`
      },
      body: JSON.stringify(body)
    });
    const payload: unknown = await upstream.json().catch(() => ({ error: "invalid_upstream_response" }));
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "progress_service_unavailable" }, { status: 502 });
  }
}

export async function GET() {
  return authenticatedRequest("/api/personal/player-progress", "POST", {});
}

export async function POST(request: Request) {
  const requestOrigin = request.headers.get("origin");
  const configuredOrigin = process.env.ONIKA_WEB_ORIGIN;
  if (configuredOrigin) {
    try {
      if (!requestOrigin || new URL(requestOrigin).origin !== new URL(configuredOrigin).origin) {
        return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
    }
  }
  const input = await request.json().catch(() => null);
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }
  return authenticatedRequest("/api/personal/player-progress-save", "POST", parsed.data);
}
