import { randomToken, timingSafeEqual } from "./crypto.ts";
import type { KeyValueStore } from "./store.ts";

export interface ReviewSession {
  account_id: string;
  csrf: string;
}

const SESSION_TTL_SECONDS = 8 * 60 * 60;
const RATE_LIMIT = 8;
const RATE_WINDOW_SECONDS = 10 * 60;

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) {
      continue;
    }
    if (trimmed.slice(0, eq) === name) {
      return decodeURIComponent(trimmed.slice(eq + 1));
    }
  }
  return null;
}

export function sessionCookie(name: string, value: string, maxAge = SESSION_TTL_SECONDS): string {
  return (
    name +
    "=" +
    encodeURIComponent(value) +
    "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
    String(maxAge)
  );
}

export function clearSessionCookie(name: string): string {
  return name + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

export async function createReviewSession(
  store: KeyValueStore,
  prefix: string,
  accountId: string,
): Promise<{ id: string; session: ReviewSession }> {
  const id = randomToken(24);
  const session = { account_id: accountId, csrf: randomToken(24) };
  await store.put(prefix + ":session:" + id, JSON.stringify(session), SESSION_TTL_SECONDS);
  return { id, session };
}

export async function loadReviewSession(
  store: KeyValueStore,
  prefix: string,
  request: Request,
  cookieName: string,
): Promise<{ id: string; session: ReviewSession } | null> {
  const id = readCookie(request, cookieName);
  if (!id) {
    return null;
  }
  const raw = await store.get(prefix + ":session:" + id);
  if (!raw) {
    return null;
  }
  return { id, session: JSON.parse(raw) as ReviewSession };
}

export async function deleteReviewSession(
  store: KeyValueStore,
  prefix: string,
  id: string,
): Promise<void> {
  await store.delete(prefix + ":session:" + id);
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  return origin === new URL(request.url).origin;
}

export function csrfMatches(expected: string, given: string | null): boolean {
  if (!given) {
    return false;
  }
  return timingSafeEqual(expected, given);
}

export async function allowDemoRun(
  store: KeyValueStore,
  prefix: string,
  sessionId: string,
): Promise<boolean> {
  const key = prefix + ":demo-rate:" + sessionId;
  const raw = await store.get(key);
  const count = raw ? Number(raw) : 0;
  if (count >= RATE_LIMIT) {
    return false;
  }
  await store.put(key, String(count + 1), RATE_WINDOW_SECONDS);
  return true;
}

export function withCookie(response: Response, cookie: string): Response {
  const headers = new Headers(response.headers);
  headers.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, headers });
}
