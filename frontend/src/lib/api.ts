/**
 * Minimal typed API client.
 *
 * - The short-lived access token lives only in memory.
 * - The refresh token is an httpOnly cookie set by Django on /api/auth/,
 *   so a page reload silently restores the session via `refreshAccess()`.
 * - All requests go to same-origin `/api/...`; Next.js rewrites proxy them to Django.
 */

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, message: string, code = "error", details: unknown = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field-level validation messages, keyed by field name. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (this.details && typeof this.details === "object" && !Array.isArray(this.details)) {
      for (const [key, value] of Object.entries(this.details as Record<string, unknown>)) {
        out[key] = Array.isArray(value) ? String(value[0]) : typeof value === "object" ? JSON.stringify(value) : String(value);
      }
    }
    return out;
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<RefreshResult> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export function onUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

function buildUrl(path: string, query?: Record<string, string | number | boolean | null | undefined>) {
  let clean = path.startsWith("/") ? path : `/${path}`;
  clean = clean.replace(/\/+$/, "");
  const url = `/api${clean}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

export interface RefreshResult {
  token: string | null;
  /** The signed-in user, sent with the token so a page load needs no separate /auth/me call. */
  user?: unknown;
  /** The server couldn't be reached (offline, or the backend is down): the session may still be fine. */
  unreachable: boolean;
}

/**
 * Exchange the refresh cookie for a new access token. Tells "signed out" (the server said no)
 * apart from "unreachable", so a network blip never throws someone out of their session.
 */
/** Name of the readable cookie the server sets beside the (HttpOnly) refresh cookie. */
const SESSION_HINT = "tw_signed_in";

function mayHaveSession() {
  return typeof document === "undefined" || document.cookie.split("; ").some((c) => c.startsWith(`${SESSION_HINT}=`));
}

export async function refreshSession(): Promise<RefreshResult> {
  // Signed out (no hint cookie): don't ask, the answer would be a 401 in the console on every page.
  if (!mayHaveSession()) return { token: null, unreachable: false };
  if (!refreshPromise) {
    refreshPromise = fetch("/api/auth/token/refresh", { method: "POST", credentials: "include" })
      .then(async (res): Promise<RefreshResult> => {
        // 5xx here means the proxy couldn't reach Django, or Django failed: not a verdict on the session.
        if (res.status >= 500) return { token: null, unreachable: true };
        if (!res.ok) return { token: null, unreachable: false };
        const data = await res.json();
        accessToken = data.access ?? null;
        return { token: accessToken, user: data.user, unreachable: false };
      })
      .catch((): RefreshResult => ({ token: null, unreachable: true }))
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function refreshAccess(): Promise<string | null> {
  return (await refreshSession()).token;
}

async function parseError(res: Response): Promise<ApiError> {
  let message = res.statusText || "Request failed";
  let code = "error";
  let details: unknown = null;
  try {
    const data = await res.json();
    if (data?.error) {
      message = data.error.message ?? message;
      code = data.error.code ?? code;
      details = data.error.details ?? null;
    } else if (data?.detail) {
      message = data.detail;
    }
  } catch {
    if (res.status >= 500) message = "The server encountered an error. Please try again.";
  }
  return new ApiError(res.status, message, code, details);
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | number | boolean | null | undefined>;
  auth?: boolean;
  signal?: AbortSignal;
}

async function rawRequest(path: string, opts: RequestOptions, retry = true): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET"),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      credentials: "include",
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "Cannot reach the TripWise server. Check your connection and that the backend is running.", "network_error");
  }

  if (res.status === 401 && opts.auth !== false && retry) {
    const { token, unreachable } = await refreshSession();
    if (token) return rawRequest(path, opts, false);
    if (unreachable) throw new ApiError(0, "Cannot reach the TripWise server. Check your connection and try again.", "network_error");
    unauthorizedHandler?.();
  }
  return res;
}

// Identical GETs already on their way share one request (pages, layouts and hooks often ask for
// the same trip data at the same moment). Only while in flight: nothing is cached afterwards.
const inflight = new Map<string, Promise<unknown>>();

export function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const isGet = (opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET")) === "GET" && !opts.signal;
  if (!isGet) return request<T>(path, opts);
  const key = `${opts.auth === false ? "anon" : (accessToken ?? "")}|${buildUrl(path, opts.query)}`;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = request<T>(path, opts).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function request<T>(path: string, opts: RequestOptions): Promise<T> {
  const res = await rawRequest(path, opts);
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Fetch an authenticated binary (e.g. a receipt) as a Blob. */
export async function apiBlob(path: string): Promise<Blob> {
  const res = await rawRequest(path, {});
  if (!res.ok) throw await parseError(res);
  return res.blob();
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** The place a create request clashed with (HTTP 409 `duplicate_place`), or null. */
export function duplicateOf(err: unknown): { id: number; name: string; address: string } | null {
  if (!(err instanceof ApiError) || err.code !== "duplicate_place") return null;
  const existing = (err.details as { existing?: { id: number; name: string; address: string } } | null)?.existing;
  return existing ?? null;
}
