"use client";

import { clsx } from "clsx";
import { AlertTriangle, Bot, Braces, CalendarRange, CircleSlash, Lightbulb, MessageSquarePlus, SendHorizontal, Sparkles, Trash2, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { AIBadge, AIErrorNotice, UsageNote } from "@/components/ai/ai-bits";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/components/ui/feedback";
import { Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { AICapability, AIConversation, AIConversationDetail, AIMessage, AIStatus } from "@/lib/types";

const EXAMPLES: { capability: AICapability; text: string }[] = [
  { capability: "assistant", text: "What should we pack for the weather at this time of year?" },
  { capability: "assistant", text: "Which of our days looks the most packed?" },
  { capability: "assistant", text: "Which saved restaurants does the group like most?" },
  { capability: "assistant", text: "Any etiquette tips we should know before we go?" },
];

function ContextModal({ tripId, onClose }: { tripId: number; onClose: () => void }) {
  const ctx = useApi<Record<string, unknown>>(`/trips/${tripId}/ai/context`);
  return (
    <Modal open onClose={onClose} size="lg" title="What the assistant is told" description="Exactly what TripWise shares about this trip when you ask a question. No emails, names of members or individual balances are included.">
      {ctx.loading ? (
        <LoadingState />
      ) : ctx.error ? (
        <ErrorState message={ctx.error.message} onRetry={ctx.reload} />
      ) : (
        <pre className="max-h-[60vh] overflow-auto rounded-xl bg-navy-50 p-4 text-xs leading-relaxed text-ink">{JSON.stringify(ctx.data, null, 2)}</pre>
      )}
    </Modal>
  );
}

export default function AssistantPage() {
  const { trip } = useTrip();
  const toast = useToast();
  const base = `/trips/${trip.id}/ai`;
  const status = useApi<AIStatus>(`${base}/status`);
  const convs = useApi<AIConversation[]>(`${base}/conversations`);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [detail, setDetail] = useState<AIConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [draft, setDraft] = useState("");
  const [capability, setCapability] = useState<AICapability>("assistant");
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState<AIConversation | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [sendError, setSendError] = useState<unknown>(null);
  const [followUps, setFollowUps] = useState<string[]>([]);

  const services = status.data?.services ?? [];
  const connected = status.data?.connected ?? false;

  const openConversation = useCallback(
    async (id: number) => {
      setActiveId(id);
      setDetailLoading(true);
      try {
        setDetail(await api<AIConversationDetail>(`${base}/conversations/${id}`));
      } catch (err) {
        toast(err instanceof ApiError ? err.message : "Could not open conversation", "error");
      } finally {
        setDetailLoading(false);
      }
    },
    [base, toast],
  );

  useEffect(() => {
    if (activeId === null && convs.data?.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- open the latest conversation once loaded
      void openConversation(convs.data[0].id);
    }
  }, [convs.data, activeId, openConversation]);

  async function send(text?: string) {
    const content = (text ?? draft).trim();
    if (!content || sending) return;
    setSending(true);
    setSendError(null);
    setFollowUps([]);
    try {
      let convId = activeId;
      if (convId === null) {
        const c = await api<AIConversation>(`${base}/conversations`, { body: {} });
        convId = c.id;
        setActiveId(c.id);
      }
      const res = await api<{ message: AIMessage; reply: AIMessage | null; follow_ups?: string[]; error?: { code: string; message: string } }>(`${base}/conversations/${convId}/messages`, { body: { content, capability: connected ? "assistant" : capability } });
      setDraft("");
      setFollowUps(res.follow_ups ?? []);
      if (res.error) setSendError(new ApiError(503, res.error.message, res.error.code));
      status.reload();
      setDetail((d) => (d && d.id === convId ? { ...d, messages: [...d.messages, res.message, ...(res.reply ? [res.reply] : [])] } : d));
      if (!detail || detail.id !== convId) await openConversation(convId);
      convs.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not save message", "error");
    } finally {
      setSending(false);
    }
  }


  return (
    <div>
      <PageHeader
        title="Ask TripWise"
        subtitle={connected ? "Travel questions about this trip, answered from your plans. Suggestions only: nothing changes without you." : "Save questions for the travel assistant"}
        actions={
          <>
            <Badge tone={connected ? "success" : "neutral"}>
              {connected ? <Sparkles className="mr-1 inline h-3.5 w-3.5" /> : <CircleSlash className="mr-1 inline h-3.5 w-3.5" />}
              {connected ? "AI on" : "AI off"}
            </Badge>
            <Button variant="secondary" icon={<Braces className="h-4 w-4" />} onClick={() => setShowContext(true)}>
              What it&apos;s told
            </Button>
          </>
        }
      />

      {status.error ? (
        <ErrorState message={status.error.message} onRetry={status.reload} />
      ) : (
        !connected && (
          <Notice tone="info" className="mb-5" title="AI assistance is off">
            {status.data?.message ?? "AI features are not connected."} Your questions are saved and you can plan everything manually in the itinerary.
          </Notice>
        )
      )}

      {connected && (
        <div className="mb-5 grid grid-cols-3 gap-2 sm:mb-6 sm:gap-3">
          {[
            { href: `/trips/${trip.id}/itinerary?plan=`, icon: CalendarRange, title: "Plan a day", text: "Turn ideas into a timeline you can edit" },
            { href: `/trips/${trip.id}/discover`, icon: Lightbulb, title: "Find things to do", text: "Ideas that suit your group" },
            { href: `/trips/${trip.id}/discover`, icon: UtensilsCrossed, title: "Decide where to eat", text: "Help choosing from saved spots" },
          ].map((q) => (
            <Link key={q.title} href={q.href} className="group flex flex-col items-center gap-1.5 rounded-[var(--radius-card)] border border-line bg-white p-3 text-center transition-[border-color,box-shadow] hover:border-navy-200 hover:shadow-[var(--shadow-card)] sm:flex-row sm:items-start sm:gap-3 sm:p-4 sm:text-left">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-100 text-navy-800">
                <q.icon className="h-4.5 w-4.5" />
              </span>
              <span>
                <span className="block text-xs font-semibold leading-tight text-navy-900 group-hover:underline sm:text-sm">{q.title}</span>
                <span className="hidden text-xs text-muted sm:block">{q.text}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="order-2 h-fit lg:order-none">
          <CardHeader
            title="Conversations"
            action={
              <Button
                size="sm"
                variant="ghost"
                icon={<MessageSquarePlus className="h-4 w-4" />}
                onClick={() => {
                  setActiveId(null);
                  setDetail(null);
                  setDraft("");
                }}
              >
                New
              </Button>
            }
          />
          <CardBody className="pt-0">
            <p className="mb-3 text-xs text-muted">Private to you. Other members can&apos;t see these.</p>
            {convs.loading ? (
              <LoadingState />
            ) : convs.error ? (
              <ErrorState message={convs.error.message} onRetry={convs.reload} />
            ) : !convs.data?.length ? (
              <p className="text-sm text-muted">No conversations yet.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {convs.data.map((c) => (
                  <li key={c.id} className="group flex items-center gap-1">
                    <button type="button" onClick={() => openConversation(c.id)} className={clsx("min-w-0 flex-1 rounded-xl px-3 py-2 text-left", c.id === activeId ? "bg-navy-50" : "hover:bg-navy-50")}>
                      <div className="truncate text-sm font-medium">{c.title || "Untitled"}</div>
                      <div className="text-xs text-muted">
                        {c.message_count} saved · {timeAgo(c.updated_at)}
                      </div>
                    </button>
                    <button type="button" aria-label={`Delete ${c.title || "conversation"}`} onClick={() => setDeleting(c)} className="rounded-lg p-1.5 text-muted hover:text-danger focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card className="order-1 flex min-h-[440px] flex-col overflow-hidden lg:order-none">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6" role="log" aria-label="Conversation">
            {detailLoading ? (
              <LoadingState />
            ) : !detail || detail.messages.length === 0 ? (
              <div>
                <EmptyState icon={<Bot className="h-6 w-6" />} title={connected ? "Ask anything about this trip" : "Write down what you'd ask"} description={connected ? "Answers use your saved plans. Opening hours, prices and travel times should always be checked before you go." : "Your questions are saved here. No reply is generated while AI is off."} className="py-8" />
                <div className="mx-auto grid max-w-xl gap-2 sm:grid-cols-2">
                  {EXAMPLES.map((e) => (
                    <button
                      key={e.text}
                      type="button"
                      onClick={() => {
                        setDraft(e.text);
                        setCapability(e.capability);
                      }}
                      className="rounded-xl border border-line bg-white px-3 py-2.5 text-left text-sm text-ink hover:border-navy-300"
                    >
                      {e.text}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ol className="flex flex-col gap-4">
                {detail.messages.map((m, idx) => (
                  <li key={m.id} className={clsx("flex flex-col", m.role === "USER" ? "items-end" : "items-start")}>
                    <div className={clsx("max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-6", m.role === "USER" ? "bg-navy-800 text-white" : "border border-line bg-white text-ink")}>{m.content}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                      {m.role !== "USER" && <AIBadge label="AI answer" />}
                      <span>{formatTime(m.created_at)}</span>
                      {m.status === "FAILED" && (
                        <span className="inline-flex items-center gap-1 text-warning">
                          <AlertTriangle className="h-3 w-3" /> No answer
                        </span>
                      )}
                      {m.status === "NOT_SENT" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-navy-100 px-2 py-0.5">
                          <CircleSlash className="h-3 w-3" /> Saved while AI was off
                        </span>
                      )}
                      {m.role === "USER" && (m.status === "NOT_SENT" || m.status === "FAILED") && connected && !sending && !detail.messages.slice(idx + 1).some((later) => later.role === "USER" && later.content === m.content) && (
                        <button type="button" onClick={() => send(m.content)} className="font-semibold text-navy-700 underline hover:text-navy-900">
                          Ask now
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {sending && connected && (
              <div className="mt-4 flex items-center gap-2 text-sm text-muted" role="status">
                <span className="inline-flex gap-1 rounded-2xl border border-line bg-white px-4 py-3" aria-hidden>
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-navy-400 [animation-delay:-0.3s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-navy-400 [animation-delay:-0.15s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-navy-400" />
                </span>
                TripWise is thinking…
              </div>
            )}
            {followUps.length > 0 && !sending && (
              <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Suggested follow-up questions">
                {followUps.map((f) => (
                  <button key={f} type="button" onClick={() => send(f)} className="rounded-full border border-navy-200 bg-white px-3 py-1.5 text-xs font-medium text-navy-800 hover:bg-navy-50">
                    {f}
                  </button>
                ))}
              </div>
            )}
            {sending && connected && <p className="mt-4 text-sm text-muted">TripWise is thinking…</p>}
            <AIErrorNotice error={sendError} className="mt-4" manualHint="Your question was saved." />
          </div>
          <form
            className="border-t border-line bg-white p-3 sm:p-4"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <div className="flex items-end gap-2">
              {!connected && (
                <div className="hidden w-48 shrink-0 sm:block">
                  <Select aria-label="What this is about" value={capability} onChange={(e) => setCapability(e.target.value as AICapability)}>
                    {(services.length ? services : [{ key: "assistant" as const, name: "Travel assistant" }]).map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              <Textarea
                aria-label="Message for the assistant"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                maxLength={4000}
                rows={1}
                placeholder={connected ? "Ask about your trip…" : "Save a question…"}
                className="min-h-[44px] flex-1 resize-none"
              />
              <Button type="submit" loading={sending} disabled={!draft.trim()} icon={<SendHorizontal className="h-4 w-4" />}>
                {connected ? "Ask" : "Save"}
              </Button>
            </div>
            {connected && (
              <div className="mt-2">
                <UsageNote status={status.data} />
              </div>
            )}
          </form>
        </Card>
      </div>

      {showContext && <ContextModal tripId={trip.id} onClose={() => setShowContext(false)} />}
      <ConfirmDialog
        open={!!deleting}
        title="Delete this conversation?"
        message="Its saved messages are removed permanently."
        confirmLabel="Delete"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api(`${base}/conversations/${deleting.id}`, { method: "DELETE" });
          if (deleting.id === activeId) {
            setActiveId(null);
            setDetail(null);
          }
          await convs.reload();
        }}
      />
    </div>
  );
}
