"use client";

import { clsx } from "clsx";
import { AlarmClock, BellOff, CalendarClock, CheckCheck, CircleAlert, CircleCheck, CircleX, HandCoins, Mail, MailOpen, Megaphone, Receipt, Route, Trash2, UserPlus, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { SegmentedControl, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { announceUnreadCount } from "@/lib/notifications";
import type { AppNotification, NotificationKind, NotificationPage, Overview } from "@/lib/types";
import { MoneyText } from "@/components/money-text";

const KIND_META: Record<NotificationKind, { icon: LucideIcon; tone: string }> = {
  EXPENSE_NEW: { icon: Receipt, tone: "bg-navy-50 text-navy-700" },
  EXPENSE_ASSIGNED: { icon: Receipt, tone: "bg-navy-50 text-navy-700" },
  EXPENSE_UPDATED: { icon: Receipt, tone: "bg-navy-50 text-navy-700" },
  PAYMENT_DUE_SOON: { icon: AlarmClock, tone: "bg-warning-soft text-warning" },
  PAYMENT_OVERDUE: { icon: CircleAlert, tone: "bg-danger-soft text-danger" },
  REIMBURSEMENT_SUBMITTED: { icon: HandCoins, tone: "bg-navy-100 text-navy-700" },
  REIMBURSEMENT_CONFIRMED: { icon: CircleCheck, tone: "bg-success-soft text-success" },
  REIMBURSEMENT_REJECTED: { icon: CircleX, tone: "bg-danger-soft text-danger" },
  INVITATION: { icon: Mail, tone: "bg-navy-100 text-navy-700" },
  MEMBER_JOINED: { icon: UserPlus, tone: "bg-navy-100 text-ink" },
  ITINERARY_UPDATED: { icon: Route, tone: "bg-navy-100 text-ink" },
  ANNOUNCEMENT: { icon: Megaphone, tone: "bg-navy-100 text-navy-700" },
};

const FILTERS = {
  all: "",
  payments: "PAYMENT_DUE_SOON,PAYMENT_OVERDUE,REIMBURSEMENT_SUBMITTED,REIMBURSEMENT_CONFIRMED,REIMBURSEMENT_REJECTED,EXPENSE_NEW,EXPENSE_ASSIGNED,EXPENSE_UPDATED",
  trips: "INVITATION,MEMBER_JOINED,ITINERARY_UPDATED,ANNOUNCEMENT",
} as const;
type Filter = keyof typeof FILTERS;

function bucket(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = (today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000;
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "This week";
  return "Earlier";
}

export default function NotificationsPage() {
  const router = useRouter();
  const toast = useToast();
  const [unreadOnly, setUnreadOnly] = useState<"all" | "unread">("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [trip, setTrip] = useState("");
  const [items, setItems] = useState<AppNotification[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trips = useApi<Overview>("/overview");

  const query = useMemo(() => ({ unread: unreadOnly === "unread" ? 1 : undefined, kind: FILTERS[filter] || undefined, trip: trip || undefined }), [unreadOnly, filter, trip]);

  const sync = useCallback((n: number) => {
    setUnread(n);
    announceUnreadCount(n);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await api<NotificationPage>("/notifications", { query });
      setItems(page.results);
      setHasMore(page.has_more);
      sync(page.unread);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load notifications");
    } finally {
      setLoading(false);
    }
  }, [query, sync]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    load();
  }, [load]);

  async function loadMore() {
    const last = items.at(-1);
    if (!last) return;
    setMore(true);
    try {
      const page = await api<NotificationPage>("/notifications", { query: { ...query, before: last.id } });
      setItems((prev) => [...prev, ...page.results]);
      setHasMore(page.has_more);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not load more", "error");
    } finally {
      setMore(false);
    }
  }

  async function setRead(n: AppNotification, is_read: boolean) {
    if (n.is_read === is_read) return;
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read } : x)));
    sync(Math.max(0, unread + (is_read ? -1 : 1)));
    try {
      await api(`/notifications/${n.id}`, { method: "PATCH", body: { is_read } });
    } catch (err) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: n.is_read } : x)));
      sync(unread);
      toast(err instanceof ApiError ? err.message : "Could not update", "error");
    }
  }

  async function remove(n: AppNotification) {
    try {
      await api(`/notifications/${n.id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((x) => x.id !== n.id));
      if (!n.is_read) sync(Math.max(0, unread - 1));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not delete", "error");
    }
  }

  async function markAll() {
    try {
      const res = await api<{ updated: number; unread: number }>("/notifications/read-all", { body: trip ? { trip: Number(trip) } : {} });
      setItems((prev) => prev.map((x) => (!trip || String(x.trip?.id) === trip ? { ...x, is_read: true } : x)));
      sync(res.unread);
      toast(res.updated ? `Marked ${res.updated} as read` : "Nothing unread");
      if (unreadOnly === "unread") load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not update", "error");
    }
  }

  function open(n: AppNotification) {
    void setRead(n, true);
    if (n.link) router.push(n.link);
  }

  const groups = useMemo(() => {
    const out: { label: string; rows: AppNotification[] }[] = [];
    for (const n of items) {
      const label = bucket(n.created_at);
      if (out.at(-1)?.label !== label) out.push({ label, rows: [] });
      out.at(-1)!.rows.push(n);
    }
    return out;
  }, [items]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "You're all caught up"}
        actions={
          <Button variant="secondary" icon={<CheckCheck className="h-4 w-4" />} onClick={markAll} disabled={!unread}>
            Mark all as read
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedControl
          value={unreadOnly}
          onChange={setUnreadOnly}
          options={[
            { value: "all", label: "All" },
            { value: "unread", label: `Unread${unread ? ` (${unread})` : ""}` },
          ]}
        />
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Everything" },
            { value: "payments", label: "Money" },
            { value: "trips", label: "Trip updates" },
          ]}
        />
        <div className="ml-auto w-48">
          <Select aria-label="Filter by trip" value={trip} onChange={(e) => setTrip(e.target.value)}>
            <option value="">All trips</option>
            {(trips.data?.trips ?? []).map((r) => (
              <option key={r.trip.id} value={r.trip.id}>
                {r.trip.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<BellOff className="h-6 w-6" />}
          title={unreadOnly === "unread" ? "No unread notifications" : "Nothing here yet"}
          description="Expense assignments, payment deadlines, reimbursements, invitations and announcements show up here."
        />
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{g.label}</h2>
              <Card className="divide-y divide-line overflow-hidden">
                {g.rows.map((n) => {
                  const meta = KIND_META[n.kind] ?? { icon: CalendarClock, tone: "bg-navy-100 text-ink" };
                  const Icon = meta.icon;
                  return (
                    <div key={n.id} data-testid="notification" className={clsx("group flex items-start gap-3 px-4 py-3.5 transition-colors", n.is_read ? "bg-white" : "bg-navy-50")}>
                      <span className={clsx("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", meta.tone)} aria-hidden>
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                      <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                        <div className={clsx("text-sm", n.is_read ? "text-ink" : "font-semibold text-navy-900")}><MoneyText text={n.title} /></div>
                        {n.body && <p className="mt-0.5 line-clamp-2 text-sm text-muted"><MoneyText text={n.body} /></p>}
                        <div className="mt-1 text-xs text-muted">
                          {n.kind_label}
                          {n.trip && ` · ${n.trip.name}`} · {timeAgo(n.created_at)}
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        {!n.is_read && (
                          <span className="mr-1 h-2 w-2 rounded-full bg-navy-500">
                            <span className="sr-only">Unread</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setRead(n, !n.is_read)}
                          aria-label={n.is_read ? "Mark unread" : "Mark read"}
                          title={n.is_read ? "Mark unread" : "Mark read"}
                          className="rounded-lg p-1.5 text-navy-700 opacity-70 hover:bg-navy-100 hover:opacity-100"
                        >
                          {n.is_read ? <Mail className="h-4 w-4" /> : <MailOpen className="h-4 w-4" />}
                        </button>
                        <button type="button" aria-label="Delete notification" title="Delete" onClick={() => remove(n)} className="rounded-lg p-1.5 text-muted opacity-70 hover:bg-navy-100 hover:text-danger hover:opacity-100">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </Card>
            </section>
          ))}
          {hasMore && (
            <div className="flex justify-center">
              <Button variant="ghost" loading={more} onClick={loadMore}>
                Load older notifications
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
