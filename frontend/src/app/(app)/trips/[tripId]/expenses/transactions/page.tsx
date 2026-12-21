"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { clsx } from "clsx";
import { Paperclip, Plus, Receipt, Search } from "lucide-react";
import { ExpenseDetailModal } from "@/components/expenses/expense-detail";
import { ExpenseFormModal } from "@/components/expenses/expense-form";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/lib/auth";
import { CATEGORIES, CATEGORY_MAP, STATUS_META, deadlineNote } from "@/lib/expenses";
import { formatDate, todayISO } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { EffectiveStatus, Expense } from "@/lib/types";
import { Money, expenseRate } from "@/components/money";
import { revealInStrip } from "@/lib/reveal";

type SortKey = "date_desc" | "date_asc" | "amount_desc" | "amount_asc" | "deadline";
const SORTS: { value: SortKey; label: string }[] = [
  { value: "date_desc", label: "Newest first" },
  { value: "date_asc", label: "Oldest first" },
  { value: "amount_desc", label: "Highest amount" },
  { value: "amount_asc", label: "Lowest amount" },
  { value: "deadline", label: "Payment deadline" },
];

function sortExpenses(list: Expense[], key: SortKey) {
  const arr = [...list];
  // Amounts compare in the trip's base currency so mixed currencies sort correctly.
  const amt = (e: Expense) => Number(e.base_amount);
  switch (key) {
    case "date_asc":
      return arr.sort((a, b) => a.expense_date.localeCompare(b.expense_date) || a.id - b.id);
    case "amount_desc":
      return arr.sort((a, b) => amt(b) - amt(a));
    case "amount_asc":
      return arr.sort((a, b) => amt(a) - amt(b));
    case "deadline":
      return arr.sort((a, b) => (a.payment_deadline ?? "9999").localeCompare(b.payment_deadline ?? "9999") || a.expense_date.localeCompare(b.expense_date));
    default:
      return arr.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.id - a.id);
  }
}

const STATUS_FILTERS: { value: "" | EffectiveStatus; label: string }[] = [
  { value: "", label: "All" },
  { value: "PLANNED", label: "Planned" },
  { value: "PENDING", label: "Pending" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "PAID", label: "Paid" },
];

function Transactions() {
  const { trip } = useTrip();
  const { user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const [status, setStatus] = useState<"" | EffectiveStatus>("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [mine, setMine] = useState(false);
  // From an itinerary day's spending panel: only expenses dated that day.
  const [onDate, setOnDate] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : ""));
  const [sort, setSort] = useState<SortKey>("date_desc");
  const [creating, setCreating] = useState(() => params.get("new") === "1");
  const [editing, setEditing] = useState<Expense | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(() => (params.get("expense") ? Number(params.get("expense")) : null));

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const expenses = useApi<Expense[]>(`/trips/${trip.id}/expenses`, { status, category, search: debounced, mine: mine ? 1 : undefined, date_from: onDate || undefined, date_to: onDate || undefined });
  const selected = expenses.data?.find((e) => e.id === selectedId) ?? null;

  const grouped = useMemo(() => {
    const sorted = sortExpenses(expenses.data ?? [], sort);
    // Date sorts group by day; other sorts read best as one flat list.
    if (sort !== "date_desc" && sort !== "date_asc") return [["", sorted] as [string, Expense[]]];
    const groups = new Map<string, Expense[]>();
    for (const e of sorted) {
      const list = groups.get(e.expense_date) ?? [];
      list.push(e);
      groups.set(e.expense_date, list);
    }
    return [...groups.entries()];
  }, [expenses.data, sort]);
  const filtered = !!(status || category || debounced || mine || onDate);

  function upsert(e: Expense) {
    expenses.setData((list) => {
      const arr = list ?? [];
      return arr.some((x) => x.id === e.id) ? arr.map((x) => (x.id === e.id ? e : x)) : [e, ...arr];
    });
  }

  function closeDetail() {
    setSelectedId(null);
    if (params.get("expense")) router.replace(`/trips/${trip.id}/expenses/transactions`);
  }

  return (
    <div>
      <PageHeader
        title="Expenses"
        subtitle="Every planned, pending and paid group expense."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
            Add expense
          </Button>
        }
      />
      <div className="mb-5 flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search description, location, booking ref…" className="pl-9" aria-label="Search expenses" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="sm:w-44" aria-label="Sort expenses">
            {SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Select value={category} onChange={(e) => setCategory(e.target.value)} className="sm:w-44" aria-label="Filter by category">
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 overflow-x-auto scrollbar-none" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                ref={status === f.value ? revealInStrip : undefined}
                onClick={() => setStatus(f.value)}
                aria-pressed={status === f.value}
                className={clsx("whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors", status === f.value ? "bg-navy-900 text-white" : "border border-line bg-white text-slate-600 hover:border-line-strong hover:text-navy-900")}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4">
            {onDate && (
              <button
                type="button"
                onClick={() => {
                  setOnDate("");
                  router.replace(`/trips/${trip.id}/expenses/transactions`);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-navy-100 px-3 py-1 text-[13px] font-semibold text-navy-900 hover:bg-navy-200"
                aria-label={`Showing ${formatDate(onDate, { weekday: "short", day: "numeric", month: "short" })} only. Show all dates`}
                data-testid="date-filter"
              >
                {formatDate(onDate, { weekday: "short", day: "numeric", month: "short" })} <span aria-hidden>×</span>
              </button>
            )}
            <Checkbox label="Involving me" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            {expenses.data && (
              <span className="text-[13px] text-muted" aria-live="polite">
                {expenses.data.length} expense{expenses.data.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
        </div>
      </div>

      {expenses.loading ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : expenses.error ? (
        <ErrorState message={expenses.error.message} onRetry={expenses.reload} />
      ) : !expenses.data?.length ? (
        <Card>
          <EmptyState
            icon={<Receipt className="h-6 w-6" />}
            title={filtered ? "No matching expenses" : "No expenses yet"}
            description={filtered ? "Try clearing some filters." : "Add your first booking, meal or ticket. Planned costs help forecast the budget."}
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
                Add expense
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {grouped.map(([date, items]) => (
            <section key={date}>
              {date && <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{formatDate(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</h3>}
              <Card className="divide-y divide-line overflow-hidden">
                {items.map((e) => {
                  const cat = CATEGORY_MAP[e.category];
                  const st = STATUS_META[e.effective_status];
                  const share = e.splits.find((s) => s.user.id === user?.id);
                  return (
                    <div key={e.id} className="relative flex w-full items-center gap-3 px-4 py-3.5 transition-colors hover:bg-navy-50 sm:gap-4 sm:px-5" data-testid="expense-row">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: cat.color }}>
                        <cat.icon className="h-4.5 w-4.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {/* Stretched button: the whole row opens the expense; amounts stay separately focusable. */}
                          <button type="button" onClick={() => setSelectedId(e.id)} className="line-clamp-2 text-left font-semibold leading-snug text-navy-900 outline-none sm:truncate after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-navy-400">
                            {e.description}
                          </button>
                          {e.has_receipt && <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Has receipt" />}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                          {e.payer ? (
                            <>
                              <Avatar id={e.payer.id} name={e.payer.name} src={e.payer.avatar} size={16} />
                              <span className="truncate">{e.payer.id === user?.id ? "You" : e.payer.name} {e.status === "PAID" ? "paid" : "to pay"}</span>
                            </>
                          ) : (
                            <span>Payer not decided</span>
                          )}
                          <span aria-hidden="true" className="hidden sm:inline">·</span>
                          <span className="hidden shrink-0 sm:inline">{e.splits.length} sharing</span>
                          {e.payment_deadline && e.status !== "PAID" && (sort === "deadline" || deadlineNote(e.payment_deadline, todayISO()).overdue || deadlineNote(e.payment_deadline, todayISO()).soon) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={`shrink-0 ${deadlineNote(e.payment_deadline, todayISO()).overdue ? "font-medium text-danger" : ""}`}>
                                Due {formatDate(e.payment_deadline)}
                                <span className="max-sm:hidden"> ({deadlineNote(e.payment_deadline, todayISO()).text})</span>
                              </span>
                            </>
                          )}
                          {!date && sort !== "deadline" && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="shrink-0">{formatDate(e.expense_date)}</span>
                            </>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-xs text-muted sm:hidden">
                          <Badge tone={st.tone}>{st.label}</Badge>
                          <span className="whitespace-nowrap">{e.splits.length} sharing</span>
                        </div>
                      </div>
                      <div className="hidden sm:block">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <div className="relative z-10 shrink-0 text-right">
                        <div className="font-semibold tabular text-navy-900"><Money amount={e.amount} currency={e.currency} rate={expenseRate(e, trip.base_currency)} /></div>
                        <div className="text-xs tabular text-muted">{share ? <><span className="hidden sm:inline">Your share </span><span className="sm:hidden">Yours </span><Money amount={share.share_amount} currency={e.currency} rate={expenseRate(e, trip.base_currency)} /></> : "Not involved"}</div>
                      </div>
                    </div>
                  );
                })}
              </Card>
            </section>
          ))}
        </div>
      )}

      {creating && (
        <ExpenseFormModal
          open
          trip={trip}
          onClose={() => setCreating(false)}
          onSaved={(e) => {
            upsert(e);
            toast("Expense added");
          }}
        />
      )}
      {editing && (
        <ExpenseFormModal
          open
          trip={trip}
          expense={editing}
          onClose={() => setEditing(null)}
          onSaved={(e) => {
            upsert(e);
            toast("Expense updated");
          }}
        />
      )}
      {selected && !editing && (
        <ExpenseDetailModal
          trip={trip}
          expense={selected}
          onClose={closeDetail}
          onEdit={() => setEditing(selected)}
          onChanged={upsert}
          onDeleted={(id) => {
            expenses.setData((list) => (list ?? []).filter((x) => x.id !== id));
            closeDetail();
          }}
        />
      )}
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense>
      <Transactions />
    </Suspense>
  );
}
