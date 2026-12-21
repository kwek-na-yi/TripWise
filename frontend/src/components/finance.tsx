"use client";

import { clsx } from "clsx";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import type { ReactNode } from "react";
import { money, toNumber } from "@/lib/format";
import type { HealthFlag, TripAnalytics } from "@/lib/types";
import { Money } from "@/components/money";

const FLAG_META: Record<HealthFlag["level"], { icon: typeof Info; cls: string; label: string }> = {
  critical: { icon: OctagonAlert, cls: "bg-danger-soft text-danger", label: "Critical" },
  serious: { icon: AlertOctagon, cls: "bg-danger-soft text-danger", label: "Serious" },
  warning: { icon: AlertTriangle, cls: "bg-warning-soft text-warning", label: "Warning" },
  info: { icon: Info, cls: "bg-navy-50 text-navy-700", label: "Info" },
};

const HEALTH_META: Record<TripAnalytics["health"]["state"], { cls: string; icon: typeof Info }> = {
  on_track: { cls: "bg-success-soft text-success", icon: CheckCircle2 },
  watch: { cls: "bg-warning-soft text-warning", icon: AlertTriangle },
  over: { cls: "bg-danger-soft text-danger", icon: AlertOctagon },
  no_budget: { cls: "bg-navy-100 text-muted", icon: Info },
};

export function HealthBadge({ health }: { health: TripAnalytics["health"] }) {
  const m = HEALTH_META[health.state];
  const Icon = m.icon;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold", m.cls)}>
      <Icon className="h-3.5 w-3.5" /> {health.label}
    </span>
  );
}

/** "≈" before an amount that was converted at today's rate before it got here. */
export function Approx({ on }: { on?: boolean }) {
  return on ? <span className="mr-0.5 text-[0.85em] font-normal opacity-70" title="Converted at today's rate">≈</span> : null;
}

function FlagText({ f, currency, approx }: { f: HealthFlag; currency: string; approx?: boolean }) {
  const amt = f.amount != null ? <><Approx on={approx} /><Money amount={f.amount} currency={currency} /></> : null;
  const n = f.count ?? 0;
  switch (f.code) {
    case "overdue":
      return <>{n === 1 ? "A booking payment is" : `${n} booking payments are`} overdue{amt && <> ({amt})</>}.</>;
    case "forecast_over":
      return <>At this rate the trip ends about {amt} over budget.</>;
    case "near_budget":
      return <>Planned spending is above 90% of the budget.</>;
    case "outstanding":
      return <>{amt} still has to be paid back between members.</>;
    case "pending":
      return <>{n === 1 ? "One booking is" : `${n} bookings are`} still to be paid.</>;
    default:
      return <>{f.message}</>;
  }
}

/** `approx`: the amounts were already converted to `currency` at today's rate (SGD-first view). */
export function HealthFlags({ flags, currency, approx }: { flags: HealthFlag[]; currency: string; approx?: boolean }) {
  if (!flags.length) return <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> Nothing needs attention right now.</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {flags.map((f, i) => {
        const m = FLAG_META[f.level];
        const Icon = m.icon;
        return (
          <li key={i} className="flex items-start gap-2.5 text-sm leading-6">
            <span className={clsx("mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full", m.cls)} title={m.label}>
              <Icon className="h-3 w-3" aria-hidden="true" />
              <span className="sr-only">{m.label}: </span>
            </span>
            <span className="text-ink">
              <FlagText f={f} currency={currency} approx={approx} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Budget meter: paid (solid) + still-to-pay (lighter) against the budget, forecast tick. */
/** `approx`: `a` was converted to the home currency at today's rate (useAnalyticsDisplay). */
export function BudgetMeter({ a, approx }: { a: TripAnalytics; approx?: boolean }) {
  const budget = toNumber(a.budget);
  const actual = toNumber(a.actual);
  const expected = toNumber(a.expected);
  const forecast = toNumber(a.forecast);
  const scale = Math.max(budget, expected, forecast, 1);
  const over = budget > 0 && expected > budget;
  const cur = a.currency;
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[13px] font-medium text-muted">Left in the budget today</div>
          <div className={clsx("text-3xl font-semibold tracking-tight", toNumber(a.remaining_budget) < 0 ? "text-danger" : "text-navy-900")}>{budget ? <><Approx on={approx} /><Money amount={a.remaining_budget} currency={cur} /></> : "—"}</div>
          <div className="text-xs text-muted">
            {budget ? (
              <>
                of a <Approx on={approx} /><Money amount={budget} currency={cur} /> budget ·{" "}
                {toNumber(a.remaining_after_expected) < 0 ? (
                  <span className="font-medium text-danger">
                    <Approx on={approx} /><Money amount={-toNumber(a.remaining_after_expected)} currency={cur} /> over once planned costs are paid
                  </span>
                ) : (
                  <>
                    <Approx on={approx} /><Money amount={a.remaining_after_expected} currency={cur} /> left once planned costs are paid
                  </>
                )}
              </>
            ) : (
              "Set a budget in trip settings to track it."
            )}
          </div>
        </div>
      </div>
      <div className="relative mt-4 h-3 w-full rounded-full bg-navy-100" role="img" aria-label={`Paid ${money(actual, cur)}, expected ${money(expected, cur)}, forecast ${money(forecast, cur)}, budget ${money(budget, cur)}`}>
        <div className="absolute inset-y-0 left-0 flex gap-[2px]" style={{ width: `${(expected / scale) * 100}%` }}>
          {actual > 0 && <div className="h-full rounded-full bg-navy-700" style={{ width: `${(actual / Math.max(expected, 1)) * 100}%` }} />}
          {expected > actual && <div className={clsx("h-full flex-1 rounded-full", over ? "bg-danger/60" : "bg-navy-300")} />}
        </div>
        {budget > 0 && budget < scale && <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-ink" style={{ left: `${(budget / scale) * 100}%` }} title={`Budget ${money(budget, cur)}`} />}
        {forecast > expected && <div className="absolute -top-1.5 h-6 w-0 border-l-[1.5px] border-dashed border-muted" style={{ left: `${(forecast / scale) * 100}%` }} title={`Forecast ${money(forecast, cur)}`} />}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-navy-700" />Paid <Approx on={approx} /><Money amount={actual} currency={cur} /></span>
        <span className="inline-flex items-center gap-1.5"><span className={clsx("h-2.5 w-2.5 rounded-sm", over ? "bg-danger/60" : "bg-navy-300")} />Still to pay <Approx on={approx} /><Money amount={expected - actual} currency={cur} /></span>
        {forecast > expected && <span className="inline-flex items-center gap-1.5"><span className="w-3 border-t-[1.5px] border-dashed border-muted" />Forecast <Approx on={approx} /><Money amount={forecast} currency={cur} /></span>}
      </div>
    </div>
  );
}

/** Four plain-language figures: what's spent, what's still to pay, what's left, what's owed. */
export function FinanceStrip({ a }: { a: TripAnalytics }) {
  const cur = a.currency;
  const budget = toNumber(a.budget);
  const afterPlanned = toNumber(a.remaining_after_expected);
  const stillToPay = Math.max(0, toNumber(a.expected) - toNumber(a.actual));
  const overrun = toNumber(a.forecast_overrun);
  const items: { label: string; value: ReactNode; hint: ReactNode; tone?: "danger" | "warning" | "success" }[] = [
    { label: "Spent so far", value: <Money amount={a.actual} currency={cur} />, hint: a.budget_utilisation ? `${Math.round(toNumber(a.budget_utilisation))}% of the budget` : "Paid to shops and vendors" },
    {
      label: "Still to pay",
      value: <Money amount={stillToPay} currency={cur} />,
      hint: a.pending_count ? `${a.pending_count} booking${a.pending_count === 1 ? "" : "s"}${a.overdue_count ? `, ${a.overdue_count} overdue` : ""}` : "Nothing waiting",
      tone: a.overdue_count ? "warning" : undefined,
    },
    budget
      ? {
          label: afterPlanned < 0 ? "Over budget by" : "Left to spend",
          value: <Money amount={Math.abs(afterPlanned)} currency={cur} />,
          hint: overrun > 0 && afterPlanned >= 0 ? (
            <>Likely over by <Money amount={overrun} currency={cur} /> at this pace</>
          ) : (
            <>of a <Money amount={budget} currency={cur} /> budget, after planned costs</>
          ),
          tone: afterPlanned < 0 || overrun > 0 ? "danger" : "success",
        }
      : { label: "Left to spend", value: "—", hint: "Set a budget to track this" },
    { label: "Owed between members", value: <Money amount={a.outstanding_reimbursements} currency={cur} />, hint: toNumber(a.outstanding_reimbursements) > 0 ? "Settle up when you're ready" : "Everyone is square" },
  ];
  const toneCls = { danger: "text-danger", warning: "text-warning", success: "text-success" };
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-[var(--radius-card)] border border-line bg-line shadow-[var(--shadow-card)] [gap:1px] lg:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="min-w-0 bg-white px-4 py-4 sm:px-5">
          <div className="text-[13px] font-medium text-muted">{it.label}</div>
          <div className={clsx("mt-1 text-xl font-semibold tabular sm:text-2xl", it.tone === "danger" ? "text-danger" : "text-navy-900")}>{it.value}</div>
          <div className={clsx("mt-1 text-xs leading-5", it.tone && it.tone !== "success" ? toneCls[it.tone] : "text-muted")}>{it.hint}</div>
        </div>
      ))}
    </div>
  );
}
