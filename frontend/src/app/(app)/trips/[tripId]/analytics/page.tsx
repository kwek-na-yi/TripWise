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
import { useAnalyticsDisplay } from "@/lib/analytics-display";
import type { TripAnalytics } from "@/lib/types";
import { Money } from "@/components/money";

/** An amount; marked ≈ when converted from the trip currency at today's rate. */
function Amt({ v, currency, from }: { v: string | null; currency: string; from: string | null }) {
  return (
    <>
      {from ? <span className="mr-0.5 text-muted" title={`Converted from ${from} at today's rate`}>≈</span> : null}
      <Money amount={v ?? 0} currency={currency} />
    </>
  );
}

export default function AnalyticsPage() {
  const { trip } = useTrip();
  const res = useApi<TripAnalytics>(`/trips/${trip.id}/analytics`);
  const tripCur = trip.base_currency;
  // SGD first: in home-currency mode the trip's totals are shown in SGD at today's rate (marked ≈).
  const { a, cur, k, home, isSample, waiting } = useAnalyticsDisplay(res.data, tripCur);

  if (res.loading || waiting)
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
        subtitle={
          k
            ? `Shown in ${home}: the trip's ${tripCur} totals at today's rate (≈${isSample ? ", sample rate" : ""}). Switch to ${tripCur} above for exact figures. Reimbursements between members are not spending.`
            : `All figures in ${cur}, converted at each expense's stored rate. Reimbursements between members are not spending.`
        }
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
            <Stat label="Planned budget" value={toNumber(a.budget) ? <Amt v={a.budget} currency={cur} from={k ? tripCur : null} /> : "—"} />
            <Stat label="Actual" value={<Amt v={a.actual} currency={cur} from={k ? tripCur : null} />} hint={a.budget_utilisation ? `${a.budget_utilisation}% of budget` : "Paid to vendors"} />
            <Stat label="Expected" value={<Amt v={a.expected} currency={cur} from={k ? tripCur : null} />} hint={`${`${k ? "≈" : ""}${money(a.pending, cur)}`} pending · ${money(a.planned, cur)} planned`} />
            <Stat label="Forecast" value={<Amt v={a.forecast} currency={cur} from={k ? tripCur : null} />} tone={toNumber(a.forecast_overrun) > 0 ? "negative" : "default"} hint={toNumber(a.forecast_overrun) > 0 ? `${`${k ? "≈" : ""}${money(a.forecast_overrun, cur)}`} over budget` : a.daily_run_rate ? `Run rate ${money(a.daily_run_rate, cur)}/day` : "Equals expected until the trip starts"} />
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
                <BudgetMeter a={a} approx={!!k} />
                <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-muted">Pending vendor payments</dt>
                    <dd className="font-semibold tabular"><Amt v={a.pending} currency={cur} from={k ? tripCur : null} /></dd>
                  </div>
                  <div>
                    <dt className="text-muted">Overdue</dt>
                    <dd className={toNumber(a.overdue) > 0 ? "font-semibold tabular text-danger" : "font-semibold tabular"}><Amt v={a.overdue} currency={cur} from={k ? tripCur : null} /></dd>
                  </div>
                  <div>
                    <dt className="text-muted">Outstanding reimbursements</dt>
                    <dd className="font-semibold tabular"><Amt v={a.outstanding_reimbursements} currency={cur} from={k ? tripCur : null} /></dd>
                  </div>
                  <div>
                    <dt className="text-muted">Awaiting confirmation</dt>
                    <dd className="font-semibold tabular"><Amt v={a.awaiting_confirmation} currency={cur} from={k ? tripCur : null} /></dd>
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
              <CategoryMeterList categories={a.categories} currency={cur} approx={!!k} />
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
