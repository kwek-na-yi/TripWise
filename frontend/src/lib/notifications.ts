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
  return count;
}
