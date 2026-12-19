"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import type { DisplayMode, ReferenceRate } from "./currency-display";

/**
 * Reference rates into the signed-in user's home currency (default SGD),
 * fetched in batches and cached for the session. Used only to show
 * approximate equivalents; transactions keep their own stored rates.
 */
interface RatesValue {
  home: string;
  /** undefined while loading/unrequested, null when no rate exists. */
  rates: Record<string, ReferenceRate | null | undefined>;
  request: (code: string) => void;
  invalidate: () => void;
  /** Global display preference: home currency (SGD) first, or the original/local amount. */
  mode: DisplayMode;
  setMode: (mode: DisplayMode) => void;
}

const MODE_KEY = "tripwise:currency-mode";
const RatesContext = createContext<RatesValue>({ home: "SGD", rates: {}, request: () => {}, invalidate: () => {}, mode: "home", setMode: () => {} });

export function RatesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const home = user?.profile.home_currency || "SGD";
  const [rates, setRates] = useState<Record<string, ReferenceRate | null | undefined>>({});
  const queued = useRef(new Set<string>());
  const requested = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const homeRef = useRef(home);
  const [mode, setModeState] = useState<DisplayMode>("home");

  // Restore the saved preference after mount (localStorage is not available during SSR).
  useEffect(() => {
    const saved = window.localStorage.getItem(MODE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration of a stored preference
    if (saved === "home" || saved === "local") setModeState(saved);
  }, []);

  const setMode = useCallback((m: DisplayMode) => {
    setModeState(m);
    window.localStorage.setItem(MODE_KEY, m);
  }, []);

  const flush = useCallback(async () => {
    timer.current = null;
    const codes = [...queued.current];
    queued.current.clear();
    if (!codes.length) return;
    const forHome = homeRef.current;
    try {
      const res = await api<{ to: string; rates: Record<string, ReferenceRate | null> }>("/currencies/rates", { query: { to: forHome, from: codes.join(",") } });
      if (homeRef.current !== forHome) return;
      setRates((prev) => ({ ...prev, ...res.rates }));
    } catch {
      // Treat as unavailable rather than guessing; allow a later retry.
      codes.forEach((c) => requested.current.delete(c));
      setRates((prev) => ({ ...prev, ...Object.fromEntries(codes.map((c) => [c, null])) }));
    }
  }, []);

  const request = useCallback(
    (code: string) => {
      if (!user || !code || code === homeRef.current || requested.current.has(code)) return;
      requested.current.add(code);
      queued.current.add(code);
      if (!timer.current) timer.current = setTimeout(flush, 25);
    },
    [user, flush],
  );

  const invalidate = useCallback(() => {
    requested.current.clear();
    setRates({});
  }, []);

  // Home currency changed (or user switched): start over.
  useEffect(() => {
    if (homeRef.current === home) return;
    homeRef.current = home;
    invalidate();
  }, [home, invalidate]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => ({ home, rates, request, invalidate, mode, setMode }), [home, rates, request, invalidate, mode, setMode]);
  return <RatesContext.Provider value={value}>{children}</RatesContext.Provider>;
}

export function useHomeCurrency() {
  return useContext(RatesContext).home;
}

export function useRatesInvalidate() {
  return useContext(RatesContext).invalidate;
}

/** Reference rate for `code` into the home currency (requested lazily). */
export function useReferenceRate(code: string, enabled = true): ReferenceRate | null | undefined {
  const { rates, request, home } = useContext(RatesContext);
  useEffect(() => {
    if (enabled && code && code !== home) request(code);
  }, [enabled, code, home, request]);
  return enabled ? rates[code] : undefined;
}

export function useDisplayMode() {
  const { mode, setMode, home } = useContext(RatesContext);
  return { mode, setMode, home };
}
