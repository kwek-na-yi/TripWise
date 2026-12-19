"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { clsx } from "clsx";
import { Paperclip, Plus, Receipt, Search } from "lucide-react";
import { ExpenseDetailModal } from "@/components/expenses/expense-detail";
import { ExpenseFormModal } from "@/components/expenses/expense-form";
import { ExpenseTabs } from "@/components/expenses/expense-tabs";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/lib/auth";
import { CATEGORIES, CATEGORY_MAP, STATUS_META } from "@/lib/expenses";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { EffectiveStatus, Expense } from "@/lib/types";
import { Money, expenseRate } from "@/components/money";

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
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(() => (params.get("expense") ? Number(params.get("expense")) : null));

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const expenses = useApi<Expense[]>(`/trips/${trip.id}/expenses`, { status, category, search: debounced, mine: mine ? 1 : undefined });
  const selected = expenses.data?.find((e) => e.id === selectedId) ?? null;

  const grouped = useMemo(() => {
    const groups = new Map<string, Expense[]>();
    for (const e of expenses.data ?? []) {
      const list = groups.get(e.expense_date) ?? [];
      list.push(e);
      groups.set(e.expense_date, list);
    }
    return [...groups.entries()];
  }, [expenses.data]);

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
      <ExpenseTabs tripId={trip.id} />
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-1 overflow-x-auto scrollbar-none">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setStatus(f.value)}
              className={clsx("whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition", status === f.value ? "bg-navy-800 text-white" : "bg-white text-navy-700 border border-line hover:border-line-strong")}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="w-48 pl-9" aria-label="Search expenses" />
          </div>
          <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-44" aria-label="Filter by category">
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <Checkbox label="Involving me" checked={mine} onChange={(e) => setMine(e.target.checked)} />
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
            title={status || category || debounced || mine ? "No matching expenses" : "No expenses yet"}
            description={status || category || debounced || mine ? "Try clearing some filters." : "Add your first booking, meal or ticket. Planned costs help forecast the budget."}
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
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{formatDate(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</h3>
              <Card className="divide-y divide-line overflow-hidden">
                {items.map((e) => {
                  const cat = CATEGORY_MAP[e.category];
                  const st = STATUS_META[e.effective_status];
                  const share = e.splits.find((s) => s.user.id === user?.id);
                  return (
                    <button key={e.id} onClick={() => setSelectedId(e.id)} className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition hover:bg-navy-50 sm:px-5" data-testid="expense-row">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: cat.color }}>
                        <cat.icon className="h-4.5 w-4.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium text-navy-900">{e.description}</span>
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
                          <span>·</span>
                          <span>{e.splits.length} sharing</span>
                        </div>
                      </div>
                      <div className="hidden sm:block">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <div className="text-right">
                        <div className="font-semibold tabular text-navy-900"><Money amount={e.amount} currency={e.currency} rate={expenseRate(e, trip.base_currency)} /></div>
                        <div className="text-xs tabular text-muted">{share ? <>Your share <Money amount={share.share_amount} currency={e.currency} rate={expenseRate(e, trip.base_currency)} /></> : e.currency !== trip.base_currency ? <Money amount={e.base_amount} currency={trip.base_currency} /> : "Not involved"}</div>
                      </div>
                    </button>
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
