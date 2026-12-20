"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { useInterval } from "./hooks";

type Listener = (count: number) => void;
const listeners = new Set<Listener>();

/** Let pages that change read state refresh the header badge immediately. */
export function announceUnreadCount(count: number) {
  listeners.forEach((l) => l(count));
}

export function useUnreadCount() {
  const { status } = useAuth();
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (status !== "authenticated") return;
    try {
      const res = await api<{ unread: number }>("/notifications/unread-count");
      setCount(res.unread);
    } catch {
      /* the badge is non-critical */
    }
  }, [status]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
    listeners.add(setCount);
    return () => {
      listeners.delete(setCount);
    };
  }, [load]);

  useInterval(load, 30000);
  // Coming back to the tab: catch up straight away instead of waiting for the next tick.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);
  return count;
}

/**
 * Unread chat messages in a trip, for the "Group" badge. Zero while the chat is open (the chat
 * page marks messages read); refreshed on leaving it, every 30 s and on returning to the tab.
 */
export function useChatUnread(tripId: number | null, onChat: boolean) {
  const [state, setState] = useState<{ trip: number | null; count: number }>({ trip: null, count: 0 });

  const load = useCallback(async () => {
    if (tripId === null || onChat) return;
    try {
      const res = await api<{ unread: number }>(`/trips/${tripId}/chat/read`);
      setState({ trip: tripId, count: res.unread });
    } catch {
      /* the badge is non-critical */
    }
  }, [tripId, onChat]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  useInterval(load, tripId === null || onChat ? null : 30000);
  return onChat || state.trip !== tripId ? 0 : state.count;
}
