"use client";

import { clsx } from "clsx";
import { Bot, Braces, CalendarRange, CircleSlash, Lightbulb, MessageSquarePlus, Receipt, SendHorizontal, Trash2, UtensilsCrossed, type LucideIcon } from "lucide-react";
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

const CAP_ICON: Record<AICapability, LucideIcon> = {
  assistant: Bot,
  expenses: Receipt,
  insights: Lightbulb,
  itinerary: CalendarRange,
  food: UtensilsCrossed,
};

const EXAMPLES: { capability: AICapability; text: string }[] = [
  { capability: "insights", text: "Are we on track with our budget for the rest of the trip?" },
  { capability: "itinerary", text: "Is there a better order for tomorrow's stops?" },
  { capability: "food", text: "Which shortlisted restaurants does the group like most?" },
  { capability: "expenses", text: "Add the taxi from the airport, 1,150 TWD, split between all of us." },
];

function ContextModal({ tripId, onClose }: { tripId: number; onClose: () => void }) {
  const ctx = useApi<Record<string, unknown>>(`/trips/${tripId}/ai/context`);
  return (
    <Modal open onClose={onClose} size="lg" title="What an assistant would see" description="This snapshot is built from the trip's real data by the backend. Nothing is sent anywhere: no AI is connected.">
      {ctx.loading ? (
        <LoadingState />
      ) : ctx.error ? (
        <ErrorState message={ctx.error.message} onRetry={ctx.reload} />
      ) : (
        <pre className="max-h-[60vh] overflow-auto rounded-xl bg-cream-100 p-4 text-xs leading-relaxed text-ink">{JSON.stringify(ctx.data, null, 2)}</pre>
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

  async function send() {
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      let convId = activeId;
      if (convId === null) {
        const c = await api<AIConversation>(`${base}/conversations`, { body: {} });
        convId = c.id;
        setActiveId(c.id);
      }
      const res = await api<{ message: AIMessage; reply: AIMessage | null }>(`${base}/conversations/${convId}/messages`, { body: { content, capability } });
      setDraft("");
      setDetail((d) => (d && d.id === convId ? { ...d, messages: [...d.messages, res.message, ...(res.reply ? [res.reply] : [])] } : d));
      if (!detail || detail.id !== convId) await openConversation(convId);
      convs.reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not save message", "error");
    } finally {
      setSending(false);
    }
  }

  const services = status.data?.services ?? [];
  const connected = status.data?.connected ?? false;

  return (
    <div>
      <PageHeader
        title="AI Assistant"
        subtitle="Planned AI help for this trip"
        actions={
          <>
            <Badge tone={connected ? "success" : "neutral"}>
              <CircleSlash className="mr-1 inline h-3.5 w-3.5" />
              {connected ? "Connected" : "Not connected"}
            </Badge>
            <Button variant="secondary" icon={<Braces className="h-4 w-4" />} onClick={() => setShowContext(true)}>
              Data it would use
            </Button>
          </>
        }
      />

      {status.error ? (
        <ErrorState message={status.error.message} onRetry={status.reload} />
      ) : (
        !connected && (
          <Notice tone="warning" className="mb-5" title="No AI is connected">
            {status.data?.message ?? "AI features are not connected yet."} When an assistant is added, it will work from the same validated trip data you see elsewhere, and anything it suggests will need your approval before it changes the trip.
          </Notice>
        )
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {(status.loading ? Array.from({ length: 5 }, () => null) : services).map((s, idx) => {
          if (!s) return <div key={idx} className="h-28 animate-pulse rounded-[var(--radius-card)] bg-cream-200" />;
          const Icon = CAP_ICON[s.key] ?? Bot;
          return (
            <div key={s.key} className="rounded-[var(--radius-card)] border border-line bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-beige-100 text-navy-800">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted">{s.connected ? "Live" : "Planned"}</span>
              </div>
              <div className="mt-2 text-sm font-semibold text-navy-900">{s.name}</div>
              <p className="mt-0.5 text-xs text-muted">{s.description}</p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="h-fit">
          <CardHeader
            title="Your notes to the assistant"
            action={
              <Button
                size="sm"
                variant="ghost"
                aria-label="New conversation"
                icon={<MessageSquarePlus className="h-4 w-4" />}
                onClick={() => {
                  setActiveId(null);
                  setDetail(null);
                  setDraft("");
                }}
              />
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
                    <button type="button" onClick={() => openConversation(c.id)} className={clsx("min-w-0 flex-1 rounded-xl px-3 py-2 text-left", c.id === activeId ? "bg-navy-50" : "hover:bg-cream-100")}>
                      <div className="truncate text-sm font-medium">{c.title || "Untitled"}</div>
                      <div className="text-xs text-muted">
                        {c.message_count} saved · {timeAgo(c.updated_at)}
                      </div>
                    </button>
                    <button type="button" aria-label={`Delete ${c.title || "conversation"}`} onClick={() => setDeleting(c)} className="rounded-lg p-1.5 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card className="flex min-h-[440px] flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6" role="log" aria-label="Conversation">
            {detailLoading ? (
              <LoadingState />
            ) : !detail || detail.messages.length === 0 ? (
              <div>
                <EmptyState icon={<Bot className="h-6 w-6" />} title="Write down what you'd ask" description="Your questions are saved in this conversation. No reply is generated: the assistant isn't connected yet." className="py-8" />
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
                {detail.messages.map((m) => (
                  <li key={m.id} className={clsx("flex flex-col", m.role === "USER" ? "items-end" : "items-start")}>
                    <div className={clsx("max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm", m.role === "USER" ? "bg-navy-800 text-white" : "bg-cream-100 text-ink")}>{m.content}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                      {m.capability && <span>{services.find((s) => s.key === m.capability)?.name ?? m.capability}</span>}
                      <span>· {formatTime(m.created_at)}</span>
                      {m.status === "NOT_SENT" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cream-200 px-2 py-0.5">
                          <CircleSlash className="h-3 w-3" /> Saved, not sent to any AI
                        </span>
                      )}
                    </div>
                  </li>
                ))}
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
            <div className="flex items-end gap-2">
              <div className="w-48 shrink-0">
                <Select aria-label="What this is about" value={capability} onChange={(e) => setCapability(e.target.value as AICapability)}>
                  {(services.length ? services : [{ key: "assistant" as const, name: "Travel assistant" }]).map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </div>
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
                placeholder="Save a question for when the assistant is connected…"
                className="min-h-[44px] flex-1 resize-none"
              />
              <Button type="submit" loading={sending} disabled={!draft.trim()} icon={<SendHorizontal className="h-4 w-4" />}>
                Save
              </Button>
            </div>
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
