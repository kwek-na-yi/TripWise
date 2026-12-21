"use client";

import { scaleAmount } from "@/lib/currency-display";
import { money } from "@/lib/format";
import { useDisplayMode, useReferenceRate } from "@/lib/rates";
import type { TripAnalytics } from "@/lib/types";

const TOP = ["budget", "actual", "pending", "overdue", "planned", "expected", "forecast", "daily_run_rate", "projected_additional", "remaining_budget", "remaining_after_expected", "forecast_overrun", "outstanding_reimbursements", "awaiting_confirmation", "average_daily", "recommended_daily_allowance"] as const;

/** Every amount times k (rounded only when shown); percentages and counts untouched. */
export function scaled(a: TripAnalytics, k: number, from: string, to: string): TripAnalytics {
  // Server-written sentences quote amounts as "1,968.00 TWD": convert those too, so one page shows one currency.
  const text = (t: string) => t.replace(new RegExp(`(-?[\\d,]+(?:\\.\\d+)?) ${from}\\b`, "g"), (_, n: string) => `≈${money(Number(n.replace(/,/g, "")) * k, to)}`);
  const x = (v: string | number | null) => (v === null ? null : scaleAmount(v, k));
  // The converted figures are in `to` now: anything that reads `currency` (the budget meter, the
  // health flags) must not convert them a second time.
  const out = { ...a, currency: to } as TripAnalytics;
  for (const key of TOP) (out as unknown as Record<string, unknown>)[key] = x(a[key] as string | null);
  out.categories = a.categories.map((c) => ({ ...c, actual: x(c.actual)!, expected: x(c.expected)! }));
  out.daily = a.daily.map((d) => ({ ...d, amount: x(d.amount)!, cumulative: x(d.cumulative)! }));
  out.members = a.members.map((m) => ({ ...m, paid_for_group: x(m.paid_for_group)!, personal_share: x(m.personal_share)!, paid_on_behalf_of_others: x(m.paid_on_behalf_of_others)!, net_balance: x(m.net_balance)! }));
  out.forecast_method = text(a.forecast_method);
  out.insights = a.insights.map((i) => ({ ...i, detail: text(i.detail) }));
  out.health = { ...a.health, flags: a.health.flags.map((f) => ({ ...f, message: text(f.message), amount: f.amount == null ? f.amount : x(f.amount)! })) };
  out.goals = a.goals.map((g) => ({ ...g, target: x(g.target)!, current: x(g.current)!, expected: x(g.expected)!, remaining: x(g.remaining)! }));
  return out;
}

/**
 * Trip analytics in the display currency. In home-currency (SGD-first) mode the trip's totals,
 * chart series and server-written sentences are converted at today's rate (`k`), so one page
 * shows one currency; in local mode they are untouched. Editors must keep using `raw`.
 */
export function useAnalyticsDisplay(raw: TripAnalytics | null | undefined, tripCurrency: string) {
  const { mode, home } = useDisplayMode();
  const convert = mode === "home" && tripCurrency !== home;
  const ref = useReferenceRate(tripCurrency, convert);
  const k = convert && ref ? Number(ref.rate) : null;
  return {
    a: raw && k ? scaled(raw, k, tripCurrency, home) : raw,
    /** The currency the figures in `a` are in. */
    cur: k ? home : tripCurrency,
    k,
    home,
    isSample: !!ref?.is_sample,
    /** Still fetching the rate needed to convert. */
    waiting: convert && ref === undefined,
  };
}
