"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarClock, HandCoins, Plus, Receipt, Wallet } from "lucide-react";
import { CategorySplitBar, SpendComparisonChart } from "@/components/charts";
import { ExpenseFormModal } from "@/components/expenses/expense-form";
import { ExpenseTabs } from "@/components/expenses/expense-tabs";
import { BudgetMeter, HealthBadge, HealthFlags } from "@/components/finance";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Avatar, Badge, Stat } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { CATEGORY_MAP, STATUS_META } from "@/lib/expenses";
import { formatDate, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Expense, TripAnalytics } from "@/lib/types";
import { Money } from "@/components/money";

export default function ExpenseOverviewPage() {
  const { trip } = useTrip();
  const toast = useToast();
  const analytics = useApi<TripAnalytics>(`/trips/${trip.id}/analytics`);
  const expenses = useApi<Expense[]>(`/trips/${trip.id}/expenses`, { ordering: "-created_at" });
  const [creating, setCreating] = useState(false);
  const a = analytics.data;
  const cur = trip.base_currency;

  const recent = (expenses.data ?? []).slice(0, 6);
  const deadlines = (expenses.data ?? [])
    .filter((e) => e.status === "PENDING" && e.payment_deadline)
    .sort((x, y) => (x.payment_deadline! < y.payment_deadline! ? -1 : 1))
    .slice(0, 5);

  return (
    <div>
      <PageHeader
        title="Expenses"
        subtitle="Budget, spending and what's still to come, all in one place."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
            Add expense
          </Button>
        }
      />
      <ExpenseTabs tripId={trip.id} />
      {analytics.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : analytics.error || !a ? (
        <ErrorState message={analytics.error?.message} onRetry={analytics.reload} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
            <Card>
              <CardHeader title="Budget" action={<HealthBadge health={a.health} />} />
              <CardBody className="flex flex-col gap-6">
                <BudgetMeter a={a} />
                <div className="border-t border-line pt-4">
                  <div className="mb-2 text-sm font-semibold text-navy-900">Planned vs expected vs forecast</div>
                  <SpendComparisonChart actual={a.actual} expected={a.expected} forecast={a.forecast} budget={a.budget} currency={cur} />
                  <p className="mt-2 text-xs text-muted">{a.forecast_method}</p>
                </div>
              </CardBody>
            </Card>
            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader title="Needs attention" />
                <CardBody>
                  <HealthFlags flags={a.health.flags} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Your position" subtitle={`In ${cur}, the trip's base currency`} />
                <CardBody className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <div className="text-muted">Your share so far</div>
                    <div className="text-lg font-semibold tabular text-navy-900"><Money amount={a.me.personal_share} currency={cur} /></div>
                  </div>
                  <div>
                    <div className="text-muted">Your upcoming share</div>
                    <div className="text-lg font-semibold tabular text-navy-900"><Money amount={a.me.upcoming_share} currency={cur} /></div>
                  </div>
                  <div>
                    <div className="text-muted">You owe</div>
                    <div className={toNumber(a.me.owe) > 0 ? "text-lg font-semibold tabular text-danger" : "text-lg font-semibold tabular text-navy-900"}><Money amount={a.me.owe} currency={cur} /></div>
                  </div>
                  <div>
                    <div className="text-muted">You&apos;re owed</div>
                    <div className={toNumber(a.me.owed) > 0 ? "text-lg font-semibold tabular text-success" : "text-lg font-semibold tabular text-navy-900"}><Money amount={a.me.owed} currency={cur} /></div>
                  </div>
                  <Link href={`/trips/${trip.id}/settlements`} className="col-span-2 text-sm font-medium text-navy-700 hover:underline">
                    Go to settlements →
                  </Link>
                </CardBody>
              </Card>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Actual spent" value=<Money amount={a.actual} currency={cur} /> hint="Paid to vendors" icon={<Wallet className="h-4 w-4" />} />
            <Stat label="Pending vendor payments" value=<Money amount={a.pending} currency={cur} /> hint={`${a.pending_count} confirmed, not yet paid${a.overdue_count ? ` · ${a.overdue_count} overdue` : ""}`} tone={a.overdue_count ? "warning" : "default"} icon={<CalendarClock className="h-4 w-4" />} />
            <Stat label="Outstanding reimbursements" value=<Money amount={a.outstanding_reimbursements} currency={cur} /> hint="Owed between members, not spending" icon={<HandCoins className="h-4 w-4" />} />
            <Stat label="Daily allowance" value={a.recommended_daily_allowance != null ? <Money amount={a.recommended_daily_allowance} currency={cur} /> : "—"} hint={a.recommended_daily_allowance == null ? "Needs a budget" : toNumber(a.recommended_daily_allowance) === 0 ? "Expected spending already uses the whole budget" : "For the group, after everything expected"} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Where the money goes" subtitle="Share of expected spending by category" action={<Link href={`/trips/${trip.id}/expenses/insights`} className="text-sm font-medium text-navy-700 hover:underline">Insights</Link>} />
              <CardBody>
                {a.categories.length ? (
                  <>
                    <CategorySplitBar categories={a.categories} currency={cur} />
                    <ul className="mt-4 divide-y divide-line text-sm">
                      {a.categories.slice(0, 6).map((c) => (
                        <li key={c.category} className="flex items-center justify-between py-2">
                          <span>{c.label}</span>
                          <span className="tabular">
                            <span className="font-semibold text-navy-900"><Money amount={c.expected} currency={cur} /></span> <span className="text-xs text-muted">{c.share}%</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <EmptyState icon={<Receipt className="h-6 w-6" />} title="No expenses yet" description="Add the first one to see the breakdown." className="py-8" />
                )}
              </CardBody>
            </Card>
            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader title="Upcoming vendor deadlines" />
                <CardBody>
                  {expenses.loading ? (
                    <Skeleton className="h-20" />
                  ) : deadlines.length === 0 ? (
                    <p className="text-sm text-muted">No pending payments with deadlines.</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {deadlines.map((e) => (
                        <li key={e.id}>
                          <Link href={`/trips/${trip.id}/expenses/transactions?expense=${e.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-navy-700">
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{e.description}</span>
                              <span className="text-xs text-muted">Due {formatDate(e.payment_deadline)}</span>
                            </span>
                            <span className="flex items-center gap-2">
                              <span className="font-semibold tabular"><Money amount={e.base_amount} currency={cur} /></span>
                              <Badge tone={STATUS_META[e.effective_status].tone}>{STATUS_META[e.effective_status].label}</Badge>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Recent transactions" action={<Link href={`/trips/${trip.id}/expenses/transactions`} className="text-sm font-medium text-navy-700 hover:underline">View all</Link>} />
                <CardBody>
                  {expenses.loading ? (
                    <Skeleton className="h-32" />
                  ) : expenses.error ? (
                    <ErrorState message={expenses.error.message} onRetry={expenses.reload} className="py-4" />
                  ) : recent.length === 0 ? (
                    <p className="text-sm text-muted">Nothing recorded yet.</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {recent.map((e) => {
                        const meta = CATEGORY_MAP[e.category];
                        const Icon = meta.icon;
                        return (
                          <li key={e.id}>
                            <Link href={`/trips/${trip.id}/expenses/transactions?expense=${e.id}`} className="flex items-center gap-3 py-2.5 text-sm hover:text-navy-700">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${meta.color}1f`, color: meta.color }}>
                                <Icon className="h-4 w-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{e.description}</span>
                                <span className="text-xs text-muted">
                                  {formatDate(e.expense_date)} · {STATUS_META[e.effective_status].label}
                                </span>
                              </span>
                              {e.payer && <Avatar id={e.payer.id} name={e.payer.name} src={e.payer.avatar} size={22} />}
                              <span className="font-semibold tabular"><Money amount={e.base_amount} currency={cur} /></span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardBody>
              </Card>
            </div>
          </div>
        </div>
      )}
      <ExpenseFormModal
        trip={trip}
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          toast("Expense added");
          analytics.reload();
          expenses.reload();
        }}
      />
    </div>
  );
}
