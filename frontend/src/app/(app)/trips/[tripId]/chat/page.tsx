"use client";

import { clsx } from "clsx";
import { Megaphone, MessagesSquare, MoreHorizontal, Pencil, SendHorizontal, Trash2, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Avatar } from "@/components/ui/data";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTripSocket, type SocketEvent } from "@/lib/chat-socket";
import { formatDate, formatTime } from "@/lib/format";
import { useInterval } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { ChatMessage, ChatPage } from "@/lib/types";
import { useMenuKeyboard } from "@/components/ui/menu";

const POLL_MS = 4000;
const MAX_LEN = 4000;

function merge(list: ChatMessage[], incoming: ChatMessage[]) {
  const map = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => a.id - b.id);
}

function dayKey(iso: string) {
  return iso.slice(0, 10);
}

export default function ChatPage() {
  const { trip, isManager } = useTrip();
  const { user } = useAuth();
  const toast = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [olderLoading, setOlderLoading] = useState(false);
  const [draft, setDraft] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  useMenuKeyboard(menuRef, menuButtonRef, menu !== null, closeMenu);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastRead = useRef(0);
  const base = `/trips/${trip.id}/chat`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await api<ChatPage>(`${base}/messages`);
      setMessages(page.results);
      setHasMore(page.has_more);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load messages");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount / trip change
    load();
  }, [load]);

  const status = useTripSocket(trip.id, useCallback((e: SocketEvent) => setMessages((prev) => merge(prev, [e.message])), []));

  // Polling fallback whenever the socket isn't live.
  useInterval(
    async () => {
      const after = messages.at(-1)?.id ?? 0;
      try {
        const page = await api<ChatPage>(`${base}/messages`, { query: { after } });
        if (page.results.length) setMessages((prev) => merge(prev, page.results));
      } catch {
        /* keep trying quietly */
      }
    },
    status === "live" || loading || error ? null : POLL_MS,
  );

  // Keep pinned to the bottom when new messages arrive (unless reading history).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Mark as read.
  useEffect(() => {
    const last = messages.at(-1)?.id;
    if (!last || last <= lastRead.current || document.visibilityState !== "visible") return;
    lastRead.current = last;
    api(`${base}/read`, { body: { last_id: last } }).catch(() => undefined);
  }, [messages, base]);

  async function loadOlder() {
    const first = messages[0]?.id;
    if (!first) return;
    setOlderLoading(true);
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const page = await api<ChatPage>(`${base}/messages`, { query: { before: first } });
      stick.current = false;
      setMessages((prev) => merge(prev, page.results));
      setHasMore(page.has_more);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not load older messages", "error");
    } finally {
      setOlderLoading(false);
    }
  }

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    if (body.length > MAX_LEN) return toast(`Messages can be at most ${MAX_LEN} characters`, "error");
    setSending(true);
    try {
      if (editing) {
        const m = await api<ChatMessage>(`${base}/messages/${editing.id}`, { method: "PATCH", body: { body } });
        setMessages((prev) => merge(prev, [m]));
        setEditing(null);
      } else {
        const m = await api<ChatMessage>(`${base}/messages`, { body: { body, kind: announce ? "ANNOUNCEMENT" : "MESSAGE" } });
        stick.current = true;
        setMessages((prev) => merge(prev, [m]));
        setAnnounce(false);
      }
      setDraft("");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Message not sent", "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Group Chat"
        subtitle={`${trip.members.length} member${trip.members.length === 1 ? "" : "s"}`}
        actions={
          <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium", status === "live" ? "bg-success-soft text-success" : "bg-navy-100 text-muted")} role="status" aria-live="polite">
            {status === "live" ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {status === "live" ? "Live" : status === "connecting" ? "Connecting…" : "Checking for messages every few seconds"}
          </span>
        }
      />
      <Card className="flex h-[calc(100vh-15rem)] min-h-[440px] flex-col overflow-hidden">
        <div
          ref={scroller}
          className="flex-1 overflow-y-auto px-4 py-4 sm:px-6"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          aria-label="Messages"
          role="log"
        >
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : messages.length === 0 ? (
            <EmptyState icon={<MessagesSquare className="h-6 w-6" />} title="Start the conversation" description="Messages here are only visible to people on this trip." className="py-16" />
          ) : (
            <ol className="flex flex-col gap-1">
              {hasMore && (
                <li className="mb-3 flex justify-center">
                  <Button size="sm" variant="ghost" loading={olderLoading} onClick={loadOlder}>
                    Load earlier messages
                  </Button>
                </li>
              )}
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const mine = m.author?.id === user?.id;
                const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                const grouped = !newDay && prev && prev.author?.id === m.author?.id && prev.kind === "MESSAGE" && m.kind === "MESSAGE" && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60000;
                const canModify = !m.is_deleted && (mine || isManager);
                return (
                  <li key={m.id} data-testid="chat-message">
                    {newDay && (
                      <div className="my-3 text-center text-xs font-medium text-muted">{formatDate(m.created_at, { weekday: "long", day: "numeric", month: "long" })}</div>
                    )}
                    {m.kind === "ANNOUNCEMENT" ? (
                      <div className="my-2 rounded-2xl border border-navy-200 bg-navy-50 p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-navy-700">
                          <Megaphone className="h-3.5 w-3.5" /> Announcement · {m.author?.name ?? "Someone"} · {formatTime(m.created_at)}
                        </div>
                        <p className={clsx("mt-1.5 whitespace-pre-wrap break-words text-sm", m.is_deleted ? "italic text-muted" : "text-ink")}>{m.is_deleted ? "Announcement deleted" : m.body}</p>
                        {canModify && (
                          <button type="button" onClick={() => setDeleting(m)} className="mt-2 text-xs text-muted hover:text-danger">
                            Delete
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className={clsx("group flex items-end gap-2", mine && "flex-row-reverse", !grouped && "mt-2")}>
                        <div className="w-8 shrink-0">{!mine && !grouped && m.author && <Avatar id={m.author.id} name={m.author.name} src={m.author.avatar} size={32} />}</div>
                        <div className={clsx("flex max-w-[75%] flex-col", mine ? "items-end" : "items-start")}>
                          {!grouped && !mine && <span className="mb-0.5 ml-1 text-xs font-medium text-muted">{m.author?.name ?? "Former member"}</span>}
                          <div className="flex items-center gap-1">
                            {canModify && (
                              <div className={clsx("relative opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100", menu === m.id && "opacity-100", mine ? "order-first" : "order-last")}>
                                <button ref={menu === m.id ? menuButtonRef : undefined} type="button" aria-label="Message actions" aria-haspopup="menu" aria-expanded={menu === m.id} onClick={() => setMenu(menu === m.id ? null : m.id)} className="rounded-lg p-1 text-muted hover:bg-navy-100">
                                  <MoreHorizontal className="h-4 w-4" />
                                </button>
                                {menu === m.id && (
                                  <div ref={menuRef} className={clsx("absolute bottom-full z-10 mb-1 w-32 overflow-hidden rounded-xl border border-line bg-white py-1 text-sm shadow-[var(--shadow-pop)]", mine ? "right-0" : "left-0")} role="menu" aria-label="Message actions">
                                    {mine && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-navy-50"
                                        onClick={() => {
                                          setMenu(null);
                                          setEditing(m);
                                          setDraft(m.body);
                                        }}
                                      >
                                        <Pencil className="h-3.5 w-3.5" /> Edit
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="flex w-full items-center gap-2 px-3 py-1.5 text-danger hover:bg-navy-50"
                                      onClick={() => {
                                        setMenu(null);
                                        setDeleting(m);
                                      }}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" /> Delete
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                            <div className={clsx("whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm", m.is_deleted ? "border border-dashed border-line italic text-muted" : mine ? "bg-navy-800 text-white" : "bg-navy-50 text-ink")}>
                              {m.is_deleted ? "Message deleted" : m.body}
                            </div>
                          </div>
                          <span className="mx-1 mt-0.5 text-[11px] text-muted">
                            {formatTime(m.created_at)}
                            {m.edited_at && !m.is_deleted && " · edited"}
                          </span>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <form
          className="border-t border-line bg-white p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {editing && (
            <div className="mb-2 flex items-center justify-between rounded-xl bg-navy-50 px-3 py-1.5 text-xs text-muted">
              Editing your message
              <button
                type="button"
                className="font-medium text-navy-700"
                onClick={() => {
                  setEditing(null);
                  setDraft("");
                }}
              >
                Cancel
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <Textarea
              aria-label="Message"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={announce ? "Write an announcement for everyone…" : "Message the group… (Enter to send, Shift+Enter for a new line)"}
              maxLength={MAX_LEN}
              rows={1}
              className={clsx("min-h-[44px] flex-1 resize-none", announce && "border-navy-400 bg-navy-50")}
            />
            <Button type="submit" loading={sending} disabled={!draft.trim()} icon={<SendHorizontal className="h-4 w-4" />} aria-label={editing ? "Save edit" : "Send message"}>
              {editing ? "Save" : "Send"}
            </Button>
          </div>
          {isManager && !editing && (
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} className="h-3.5 w-3.5 accent-navy-700" />
              <Megaphone className="h-3.5 w-3.5" /> Post as announcement (notifies everyone)
            </label>
          )}
        </form>
      </Card>
      <ConfirmDialog
        open={!!deleting}
        title="Delete this message?"
        message="Everyone will see that a message was deleted. This can't be undone."
        confirmLabel="Delete"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api(`${base}/messages/${deleting.id}`, { method: "DELETE" });
          setMessages((prev) => prev.map((x) => (x.id === deleting.id ? { ...x, is_deleted: true, body: "" } : x)));
        }}
      />
    </div>
  );
}
