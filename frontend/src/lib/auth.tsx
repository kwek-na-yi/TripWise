"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, onUnauthorized, refreshSession, setAccessToken } from "./api";
import type { Me } from "./types";
import { setDisplayTimeZone } from "@/lib/format";

interface AuthState {
  user: Me | null;
  /** "offline": the server couldn't be reached while restoring the session; it retries on its own. */
  status: "loading" | "authenticated" | "anonymous" | "offline";
  /** Try restoring the session again now (after "offline"). */
  retry: () => void;
  login: (email: string, password: string) => Promise<Me>;
  register: (data: { email: string; password: string; display_name: string; home_currency?: string }) => Promise<{ user: Me; emailSent: boolean }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: (user: Me) => void;
  /** Start a session from tokens obtained elsewhere (e.g. Sign in with Google). */
  signIn: (access: string, user: Me) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [status, setStatus] = useState<AuthState["status"]>("loading");

  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { token, user: sent, unreachable } = await refreshSession();
      if (cancelled) return;
      if (!token) {
        setStatus(unreachable ? "offline" : "anonymous");
        return;
      }
      try {
        const me = (sent as Me | undefined) ?? (await api<Me>("/auth/me"));
        if (!cancelled) {
          setUser(me);
          setStatus("authenticated");
        }
      } catch (err) {
        if (cancelled) return;
        const offline = err instanceof ApiError && (err.status === 0 || err.status >= 500);
        setStatus(offline ? "offline" : "anonymous");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // While offline, try again every few seconds and as soon as the device is back online.
  useEffect(() => {
    if (status !== "offline") return;
    const timer = setInterval(retry, 8000);
    window.addEventListener("online", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
    };
  }, [status, retry]);

  useEffect(() => {
    onUnauthorized(() => {
      setAccessToken(null);
      setUser(null);
      setStatus("anonymous");
    });
    return () => onUnauthorized(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<{ access: string; user: Me }>("/auth/login", { body: { email, password }, auth: false });
    setAccessToken(res.access);
    setUser(res.user);
    setStatus("authenticated");
    return res.user;
  }, []);

  const register = useCallback(async (data: { email: string; password: string; display_name: string; home_currency?: string }) => {
    const res = await api<{ access: string; user: Me; verification_email_sent?: boolean }>("/auth/register", { body: data, auth: false });
    setAccessToken(res.access);
    setUser(res.user);
    setStatus("authenticated");
    return { user: res.user, emailSent: res.verification_email_sent !== false };
  }, []);

  const signIn = useCallback((access: string, me: Me) => {
    setAccessToken(access);
    setUser(me);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST", auth: false });
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus("anonymous");
    }
  }, []);

  const refreshUser = useCallback(async () => {
    setUser(await api<Me>("/auth/me"));
  }, []);

  // Times across the app follow the time zone chosen in Settings.
  setDisplayTimeZone(user?.profile.timezone);
  const value = useMemo(() => ({ user, status, retry, login, register, logout, refreshUser, setUser, signIn }), [user, status, retry, login, register, logout, refreshUser, signIn]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Redirects anonymous visitors to /login, preserving where they were going. */
export function useRequireAuth() {
  const { status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (status === "anonymous") {
      const search = typeof window !== "undefined" ? window.location.search : "";
      router.replace(`/login?next=${encodeURIComponent(pathname + search)}`);
    }
  }, [status, router, pathname]);
  return status;
}

/** Only allow same-site relative redirects after login. */
export function safeNext(next: string | null | undefined, fallback = "/overview") {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}
