"use client";

import { BarChart3 } from "lucide-react";
import { CategoryMeterList, CumulativeChart, DailySpendChart, MemberContributionChart, SpendComparisonChart } from "@/components/charts";
import { BudgetMeter, HealthBadge } from "@/components/finance";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { money, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { TripAnalytics } from "@/lib/types";

export default function AnalyticsPage() {
  const { trip } = useTrip();
  const res = useApi<TripAnalytics>(`/trips/${trip.id}/analytics`);
  const a = res.data;
  const cur = trip.base_currency;

  if (res.loading)
    return (
      <div>
        <PageHeader title="Analytics" />
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      </div>
    );
  if (res.error || !a)
    return (
      <div>
        <PageHeader title="Analytics" />
        <ErrorState message={res.error?.message} onRetry={res.reload} />
      </div>
    );

  const empty = toNumber(a.expected) === 0;
  return (
    <div>
      <PageHeader
        title="Analytics"
        subtitle={`All figures in ${cur}, converted at each expense's stored rate. Reimbursements between members are not spending.`}
        actions={<HealthBadge health={a.health} />}
      />
      {empty ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="No spending to analyse yet"
          description="Charts fill in as the group records planned, pending and paid expenses."
          action={<ButtonLink href={`/trips/${trip.id}/expenses/transactions`}>Go to expenses</ButtonLink>}
        />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Planned budget" value={toNumber(a.budget) ? money(a.budget, cur) : "—"} />
            <Stat label="Actual" value={money(a.actual, cur)} hint={a.budget_utilisation ? `${a.budget_utilisation}% of budget` : "Paid to vendors"} />
            <Stat label="Expected" value={money(a.expected, cur)} hint={`${money(a.pending, cur)} pending · ${money(a.planned, cur)} planned`} />
            <Stat label="Forecast" value={money(a.forecast, cur)} tone={toNumber(a.forecast_overrun) > 0 ? "negative" : "default"} hint={toNumber(a.forecast_overrun) > 0 ? `${money(a.forecast_overrun, cur)} over budget` : a.daily_run_rate ? `Run rate ${money(a.daily_run_rate, cur)}/day` : "Equals expected until the trip starts"} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Expected vs actual vs forecast" subtitle="Against the planned budget" />
              <CardBody>
                <SpendComparisonChart actual={a.actual} expected={a.expected} forecast={a.forecast} budget={a.budget} currency={cur} />
                <p className="mt-3 text-xs text-muted">{a.forecast_method}</p>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Budget utilisation" />
              <CardBody>
                <BudgetMeter a={a} />
                <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-muted">Pending vendor payments</dt>
                    <dd className="font-semibold tabular">{money(a.pending, cur)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Overdue</dt>
                    <dd className={toNumber(a.overdue) > 0 ? "font-semibold tabular text-danger" : "font-semibold tabular"}>{money(a.overdue, cur)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Outstanding reimbursements</dt>
                    <dd className="font-semibold tabular">{money(a.outstanding_reimbursements, cur)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Awaiting confirmation</dt>
                    <dd className="font-semibold tabular">{money(a.awaiting_confirmation, cur)}</dd>
                  </div>
                </dl>
              </CardBody>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Daily spending" subtitle="Paid expenses by trip day" />
              <CardBody>
                <DailySpendChart daily={a.daily} allowance={a.recommended_daily_allowance} currency={cur} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Running total" subtitle="Cumulative paid spending against the budget" />
              <CardBody>
                <CumulativeChart daily={a.daily} budget={a.budget} currency={cur} />
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Category breakdown" subtitle="Expected spending per category, split into paid and still to pay" />
            <CardBody>
              <CategoryMeterList categories={a.categories} currency={cur} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Member contributions" subtitle="Personal share is consumption; paid for group is money fronted to vendors, which is owed back rather than extra spending." />
            <CardBody>
              <MemberContributionChart members={a.members} currency={cur} />
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
