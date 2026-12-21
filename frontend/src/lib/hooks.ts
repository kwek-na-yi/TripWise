"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type RequestOptions } from "./api";

export interface Resource<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (updater: T | ((prev: T | undefined) => T)) => void;
}

/**
 * Fetch a resource on mount (and when `path`/`query` change).
 * Pass `null` as path to skip fetching.
 */
export function useApi<T>(path: string | null, query?: RequestOptions["query"]): Resource<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(path !== null);
  const queryKey = JSON.stringify(query ?? {});
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (path === null) return;
    const id = ++seq.current;
    setLoading(true);
    try {
      const result = await api<T>(path, { query: JSON.parse(queryKey) });
      if (id === seq.current) {
        setDataState(result);
        setError(null);
      }
    } catch (err) {
      if (id === seq.current) setError(err instanceof ApiError ? err : new ApiError(0, String(err)));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path, queryKey]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching on dependency change is the purpose of this hook
    void load();
  }, [load]);

  const setData = useCallback((updater: T | ((prev: T | undefined) => T)) => {
    setDataState((prev) => (typeof updater === "function" ? (updater as (p: T | undefined) => T)(prev) : updater));
  }, []);

  return { data, error, loading: loading && data === undefined, reload: load, setData };
}

/** Run `fn` every `ms` while the tab is visible. */
export function useInterval(fn: () => void, ms: number | null) {
  const saved = useRef(fn);
  useEffect(() => {
    saved.current = fn;
  }, [fn]);
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") saved.current();
    }, ms);
    return () => clearInterval(id);
  }, [ms]);
}

/**
 * Sticky offset for a sidebar that may be taller than the window: a short one sticks `gap` px
 * from the top; a tall one scrolls with the page until its bottom shows, then sticks there, so
 * none of it is ever out of reach (no inner scroll area to discover).
 */
export function useStickyTop<T extends HTMLElement>(gap = 16) {
  // A callback ref: the sidebar often mounts after a loading state, so measuring starts whenever it appears.
  const [el, ref] = useState<T | null>(null);
  const [top, setTop] = useState(gap);
  useEffect(() => {
    if (!el) return;
    const update = () => setTop(Math.min(gap, window.innerHeight - el.offsetHeight - gap));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [el, gap]);
  return { ref, top };
}
