"use client";

import { useEffect, useRef, useState } from "react";
import { getAccessToken, refreshAccess } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";

export type SocketStatus = "connecting" | "live" | "offline";
export interface SocketEvent {
  type: "created" | "updated";
  message: ChatMessage;
}

/** Hosts without WebSockets (Vercel functions) set NEXT_PUBLIC_WS_URL=off: chat just polls. */
const SOCKETS_OFF = process.env.NEXT_PUBLIC_WS_URL === "off";

/** Where the Channels server listens. Next's dev proxy doesn't carry WebSockets. */
function socketBase() {
  const configured = process.env.NEXT_PUBLIC_WS_URL;
  if (configured) return configured.replace(/\/$/, "");
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${window.location.hostname}:8000`;
}

/**
 * Live chat delivery with automatic reconnect (exponential backoff).
 * Callers should poll while status !== "live"; the socket is an enhancement.
 */
export function useTripSocket(tripId: number, onEvent: (e: SocketEvent) => void): SocketStatus {
  const [status, setStatus] = useState<SocketStatus>(SOCKETS_OFF ? "offline" : "connecting");
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });

  useEffect(() => {
    if (SOCKETS_OFF) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let ping: ReturnType<typeof setInterval> | null = null;

    const schedule = () => {
      if (closed) return;
      setStatus("offline");
      const delay = Math.min(30000, 1000 * 2 ** attempt) + Math.random() * 500;
      attempt += 1;
      timer = setTimeout(connect, delay);
    };

    async function connect() {
      if (closed) return;
      setStatus("connecting");
      const token = getAccessToken() ?? (await refreshAccess());
      if (!token || closed) return schedule();
      try {
        ws = new WebSocket(`${socketBase()}/ws/trips/${tripId}/chat/`);
      } catch {
        return schedule();
      }
      ws.onopen = () => ws?.send(JSON.stringify({ type: "auth", token }));
      ws.onmessage = (ev) => {
        let data: { type: string; message?: ChatMessage };
        try {
          data = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (data.type === "ready") {
          attempt = 0;
          setStatus("live");
          ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "ping" })), 25000);
        } else if ((data.type === "created" || data.type === "updated") && data.message) {
          handler.current({ type: data.type, message: data.message });
        }
      };
      ws.onclose = () => {
        if (ping) clearInterval(ping);
        ping = null;
        ws = null;
        schedule();
      };
      ws.onerror = () => ws?.close();
    }

    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (ping) clearInterval(ping);
      const sock = ws;
      if (!sock) return;
      sock.onmessage = sock.onclose = sock.onerror = null;
      // Closing a socket that is still connecting logs a browser warning (and happens on every
      // dev remount), so let it finish opening, then close it.
      if (sock.readyState === WebSocket.CONNECTING) sock.onopen = () => sock.close();
      else sock.close();
    };
  }, [tripId]);

  return status;
}
