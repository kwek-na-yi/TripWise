"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useState } from "react";
import { Plus, Receipt } from "lucide-react";
import { CategorySplitBar } from "@/components/charts";
import { ExpenseFormModal } from "@/components/expenses/expense-form";
import { BudgetExplainer } from "@/components/ai/budget-explainer";
import { BudgetMeter, FinanceStrip, HealthBadge, HealthFlags } from "@/components/finance";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { CATEGORY_MAP, STATUS_META, deadlineNote } from "@/lib/expenses";
import { formatDate, todayISO, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import { useAuth } from "@/lib/auth";
import type { Expense, MemberContribution, TripAnalytics } from "@/lib/types";
import { Money, expenseRate } from "@/components/money";

/** Each member: what they paid for the group, their share of costs, and where they stand after settlements. */
function GroupBalances({ members, currency, tripId, meId }: { members: MemberContribution[]; currency: string; tripId: number; meId?: number }) {
  if (!members.length) return null;
  return (
    <Card data-testid="group-balances">
      <CardHeader
        title="Who paid, who owes"
        subtitle="Paid for the group, each person's share, and the balance after settlements"
        action={
          <Link href={`/trips/${tripId}/settlements`} className="text-sm font-medium text-navy-700 hover:underline">
            Settle up
          </Link>
        }
      />
      <CardBody className="pt-0">
        <table className="w-full table-fixed text-sm max-sm:text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="w-[34%] py-2 font-medium max-sm:w-auto">Member</th>
              <th scope="col" className="py-2 text-right font-medium max-sm:hidden">Paid</th>
              <th scope="col" className="py-2 text-right font-medium max-sm:hidden">Share</th>
              <th scope="col" className="py-2 text-right font-medium max-sm:w-[40%]">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {members.map((m) => {
              const net = toNumber(m.net_balance);
              return (
                <tr key={m.user.id}>
                  <th scope="row" className="py-2.5 pr-3 text-left font-medium">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 max-sm:hidden"><Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={24} /></span>
                      <span className="min-w-0 truncate">{m.user.id === meId ? `${m.user.name} (you)` : m.user.name}</span>
                    </span>
                    <span className="mt-0.5 block text-xs font-normal text-muted sm:hidden">
                      Paid <Money amount={m.paid_for_group} currency={currency} /> · share <Money amount={m.personal_share} currency={currency} />
                    </span>
                  </th>
                  <td className="py-2.5 text-right tabular max-sm:hidden"><Money amount={m.paid_for_group} currency={currency} /></td>
                  <td className="py-2.5 text-right tabular max-sm:hidden"><Money amount={m.personal_share} currency={currency} /></td>
                  <td className={`py-2.5 text-right font-semibold tabular ${net > 0.005 ? "text-success" : net < -0.005 ? "text-danger" : "text-muted"}`}>
                    {Math.abs(net) < 0.005 ? (
                      "Settled"
                    ) : (
                      <>
                        <span className="sr-only">{net > 0 ? "is owed " : "owes "}</span>
                        <span aria-hidden className="block text-[11px] font-normal">{net > 0 ? "gets" : "owes"}</span>
                        <span className="whitespace-nowrap"><Money amount={String(Math.abs(net))} currency={currency} /></span>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-xs leading-5 text-muted">Only paid expenses count here; planned and pending ones join once they&apos;re marked paid. Balances already allow for confirmed settlements.</p>
      </CardBody>
    </Card>
  );
}

export default function ExpenseOverviewPage() {
  const { trip, isManager } = useTrip();
  const toast = useToast();
  const { user } = useAuth();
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
      {analytics.loading ? (
        <div className="flex flex-col gap-6" aria-busy="true">
          <Skeleton className="h-24 rounded-[var(--radius-card)]" />
          <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
            <Skeleton className="h-96 rounded-[var(--radius-card)]" />
            <Skeleton className="h-96 rounded-[var(--radius-card)]" />
          </div>
        </div>
      ) : analytics.error || !a ? (
        <ErrorState message={analytics.error?.message} onRetry={analytics.reload} />
      ) : expenses.data && expenses.data.length === 0 ? (
        // A new trip: one clear starting point instead of a page of zeros.
        <Card>
          <EmptyState
            icon={<Receipt className="h-6 w-6" />}
            title="No expenses yet"
            description={`Add what the group spends or has booked. TripWise splits each cost, converts it to ${cur} and works out who owes whom, so settling up at the end takes a minute.`}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
                  Add the first expense
                </Button>
                {isManager && toNumber(trip.budget) <= 0 && (
                  <ButtonLink variant="secondary" href={`/trips/${trip.id}/manage?edit=1`}>
                    Set a group budget
                  </ButtonLink>
                )}
              </div>
            }
            className="py-14"
          />
          <ul className="grid gap-3 border-t border-line p-5 text-sm text-slate-700 sm:grid-cols-3">
            <li><span className="font-semibold text-navy-900">Paid or planned.</span> Record bookings before you pay them, so the budget shows what&apos;s coming.</li>
            <li><span className="font-semibold text-navy-900">Any currency.</span> Enter amounts as they appear on the receipt; totals stay in {cur}.</li>
            <li><span className="font-semibold text-navy-900">Fair splits.</span> Split equally, by shares or exact amounts, between the people involved.</li>
          </ul>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          <FinanceStrip a={a} />
          <div className="grid items-start gap-6 lg:grid-cols-[1.45fr_1fr]">
            <div className="flex flex-col gap-6">
              <Card>
              <CardHeader title="Budget" subtitle="Paid so far and what's still to come" action={<HealthBadge health={a.health} />} />
              <CardBody className="flex flex-col gap-5">
                <BudgetMeter a={a} />
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-navy-50 px-3.5 py-2.5 text-[13px]">
                  <span className="text-slate-600">The group can spend per day</span>
                  <span className="font-semibold text-navy-900">
                    {a.recommended_daily_allowance != null ? <Money amount={a.recommended_daily_allowance} currency={cur} /> : "Needs a budget"}
                    {a.recommended_daily_allowance != null && toNumber(a.recommended_daily_allowance) === 0 && <span className="ml-1.5 font-normal text-warning">nothing spare: planned costs use the whole budget</span>}
                  </span>
                </div>
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer font-medium text-slate-600 hover:text-navy-800">How is this worked out?</summary>
                  <p className="mt-1.5 leading-5">{a.forecast_method}</p>
                  <Link href={`/trips/${trip.id}/analytics`} className="mt-1.5 inline-block font-semibold text-navy-700 hover:underline">
                    See the full charts →
                  </Link>
                </details>
              </CardBody>
            </Card>
              <GroupBalances members={a.members} currency={cur} tripId={trip.id} meId={user?.id} />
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
                          <li key={e.id} className="relative flex items-center gap-3 py-2.5 text-sm">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${meta.color}1f`, color: meta.color }}>
                                <Icon className="h-4 w-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <Link href={`/trips/${trip.id}/expenses/transactions?expense=${e.id}`} className="block truncate font-medium hover:text-navy-700 outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-navy-400">
                                  {e.description}
                                </Link>
                                <span className="text-xs text-muted">
                                  {e.effective_status === "OVERDUE" && e.payment_deadline ? (
                                    <span className="text-danger">Due {formatDate(e.payment_deadline)} · {deadlineNote(e.payment_deadline, todayISO()).text}</span>
                                  ) : (
                                    <>{formatDate(e.expense_date)} · {STATUS_META[e.effective_status].label}</>
                                  )}
                                </span>
                              </span>
                              {e.payer && <Avatar id={e.payer.id} name={e.payer.name} src={e.payer.avatar} size={22} />}
                              <span className="relative z-10 shrink-0 font-semibold tabular">
                                <Money amount={e.amount} currency={e.currency} rate={expenseRate(e, cur)} />
                              </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardBody>
              </Card>
            </div>
            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader title="Needs attention" />
                <CardBody>
                  <HealthFlags flags={a.health.flags} currency={cur} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Bookings to pay" />
                <CardBody>
                  {expenses.loading ? (
                    <Skeleton className="h-20" />
                  ) : deadlines.length === 0 ? (
                    <p className="text-sm text-muted">No pending payments with deadlines.</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {deadlines.map((e) => (
                        <li key={e.id} className="relative flex items-center justify-between gap-3 py-2.5 text-sm">
                            <span className="min-w-0">
                              <Link href={`/trips/${trip.id}/expenses/transactions?expense=${e.id}`} className="block truncate font-medium hover:text-navy-700 outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-navy-400">
                                {e.description}
                              </Link>
                              <span className={clsx("text-xs", e.payment_deadline && deadlineNote(e.payment_deadline, todayISO()).overdue ? "text-danger" : "text-muted")}>
                                Due {formatDate(e.payment_deadline)}
                                {e.payment_deadline && <> · {deadlineNote(e.payment_deadline, todayISO()).text}</>}
                              </span>
                            </span>
                            <span className="relative z-10 flex shrink-0 items-center gap-2">
                              <span className="font-semibold tabular"><Money amount={e.amount} currency={e.currency} rate={expenseRate(e, cur)} /></span>
                              <Badge tone={STATUS_META[e.effective_status].tone}>{STATUS_META[e.effective_status].label}</Badge>
                            </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Your position" subtitle="Your own share of the trip" />
                <CardBody className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  {[
                    { label: "Your share so far", value: a.me.personal_share, cls: "text-navy-900" },
                    { label: "Your upcoming share", value: a.me.upcoming_share, cls: "text-navy-900" },
                    { label: "You owe", value: a.me.owe, cls: toNumber(a.me.owe) > 0 ? "text-danger" : "text-navy-900" },
                    { label: "You're owed", value: a.me.owed, cls: toNumber(a.me.owed) > 0 ? "text-success" : "text-navy-900" },
                  ].map((r) => (
                    <div key={r.label}>
                      <div className="text-[13px] text-muted">{r.label}</div>
                      <div className={`text-lg font-semibold tabular ${r.cls}`}>
                        <Money amount={r.value} currency={cur} />
                      </div>
                    </div>
                  ))}
                  <Link href={`/trips/${trip.id}/settlements`} className="col-span-2 mt-1 text-[13px] font-semibold text-navy-700 hover:underline">
                    Go to settlements →
                  </Link>
                </CardBody>
              </Card>
              <BudgetExplainer tripId={trip.id} />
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
