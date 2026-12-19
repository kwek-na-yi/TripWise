"use client";

import { clsx } from "clsx";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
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

export function HealthFlags({ flags }: { flags: HealthFlag[] }) {
  if (!flags.length) return <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> Nothing needs attention right now.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {flags.map((f, i) => {
        const m = FLAG_META[f.level];
        const Icon = m.icon;
        return (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            <span className={clsx("mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", m.cls)}>
              <Icon className="h-3 w-3" /> {m.label}
            </span>
            <span className="text-ink">{f.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Budget meter: paid (solid) + still-to-pay (lighter) against the budget, forecast tick. */
export function BudgetMeter({ a }: { a: TripAnalytics }) {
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
          <div className="text-[13px] font-medium text-muted">Remaining budget</div>
          <div className={clsx("text-3xl font-semibold tracking-tight", toNumber(a.remaining_budget) < 0 ? "text-danger" : "text-navy-900")}>{budget ? <Money amount={a.remaining_budget} currency={cur} /> : "—"}</div>
          <div className="text-xs text-muted">{budget ? `of ${money(budget, cur)} budget · ${money(a.remaining_after_expected, cur)} after everything expected` : "Set a budget in trip settings to track it."}</div>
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
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-navy-700" />Paid <Money amount={actual} currency={cur} /></span>
        <span className="inline-flex items-center gap-1.5"><span className={clsx("h-2.5 w-2.5 rounded-sm", over ? "bg-danger/60" : "bg-navy-300")} />Still to pay <Money amount={expected - actual} currency={cur} /></span>
        {forecast > expected && <span className="inline-flex items-center gap-1.5"><span className="w-3 border-t-[1.5px] border-dashed border-muted" />Forecast <Money amount={forecast} currency={cur} /></span>}
      </div>
    </div>
  );
}
