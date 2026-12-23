import { NextRequest, NextResponse } from "next/server";

// Server-side relay for the /api-client page. Browsers block most calls to
// other websites (CORS), so the page sends the request here and this route
// makes it from the server, returning whatever the target replied.
//
// This is effectively an open HTTP relay, so it only serves logged-in
// superadmins: the caller's token is checked against the Swiftnet backend.

export const dynamic = "force-dynamic";

const BACKEND_URL =
  process.env.NODE_ENV === "production" ? "http://139.59.60.20:8000" : "http://localhost:8000";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const TIMEOUT_MS = 60_000;
const MAX_RESPONSE_CHARS = 5_000_000;

async function isSuperadmin(authorization: string | null) {
  if (!authorization) return false;
  try {
    const res = await fetch(`${BACKEND_URL}/api/user`, {
      headers: { Authorization: authorization },
      cache: "no-store",
    });
    if (!res.ok) return false;
    const user = await res.json();
    return user?.user_type === "superadmin";
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  if (!(await isSuperadmin(req.headers.get("authorization")))) {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  let input: { method?: string; url?: string; body?: string; headers?: Record<string, string> };
  try {
    input = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid relay request" }, { status: 400 });
  }

  const method = (input.method || "POST").toUpperCase();
  if (!METHODS.includes(method)) {
    return NextResponse.json({ error: `Unsupported method ${method}` }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(String(input.url || ""));
    if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error();
  } catch {
    return NextResponse.json({ error: "Enter a full URL starting with http:// or https://" }, { status: 400 });
  }

  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.headers || {})) {
    if (typeof value === "string") headers[key] = value;
  }

  const hasBody = method !== "GET" && method !== "DELETE" && typeof input.body === "string" && input.body !== "";
  if (hasBody && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
    headers["Content-Type"] = "application/json";
  }

  const started = Date.now();
  try {
    const res = await fetch(target, {
      method,
      headers,
      body: hasBody ? input.body : undefined,
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    let text = await res.text();
    const truncated = text.length > MAX_RESPONSE_CHARS;
    if (truncated) text = text.slice(0, MAX_RESPONSE_CHARS);

    return NextResponse.json({
      status: res.status,
      statusText: res.statusText,
      durationMs: Date.now() - started,
      body: text,
      truncated,
    });
  } catch (err: any) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    return NextResponse.json(
      {
        error: timedOut
          ? `No response within ${TIMEOUT_MS / 1000} seconds`
          : `Could not reach ${target.host}: ${err?.cause?.code || err?.message || "network error"}`,
      },
      { status: 502 }
    );
  }
}
