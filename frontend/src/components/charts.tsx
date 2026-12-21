"use client";

/**
 * Chart primitives. Specs follow the dataviz method: thin marks (<=24px bars,
 * 4px rounded data-ends square at the baseline, 2px lines), hairline recessive
 * grid, dashed reference lines labelled with name + number, text in text inks,
 * a hover tooltip on every chart and a table view for every chart.
 */

import { clsx } from "clsx";
import { BarChart3, Table2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CATEGORY_MAP } from "@/lib/expenses";
import { money, toNumber } from "@/lib/format";
import type { CategoryTotal, DailyPoint, MemberContribution } from "@/lib/types";

export const VIZ = {
  grid: "#e2e8f0",
  axis: "#64748b",
  text: "#17243a",
  textSecondary: "#64748b",
  surface: "#ffffff",
  /** One-hue navy ramp for actual → expected → forecast (magnitude states). */
  emphasis: "#1c3154",
  mid: "#4a70a8",
  soft: "#a3bcdd",
  muted: "#cbd5e1",
  /** Validated categorical slots 1–2 (see lib/expenses.ts). */
  series1: "#3d64b0",
  series2: "#e07b4f",
};

const axisTick = { fill: VIZ.axis, fontSize: 12 };

/** Round an axis maximum up to a clean 1 / 2 / 2.5 / 5 x 10^n step (4 intervals). */
export function niceMax(value: number, intervals = 4) {
  if (!(value > 0)) return 1;
  const raw = value / intervals;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((st) => st >= raw) ?? 10 * pow;
  return step * intervals;
}

/** Short label for mark ends: NT$950, NT$2.2K, NT$38.7K. */
function shortMoney(v: number, currency: string) {
  if (Math.abs(v) < 1000) return money(v, currency).replace(/\.00$/, "");
  return `${money(0, currency).replace(/[0-9.,]+$/, "")}${new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v)}`;
}

function compactTick(currency: string) {
  return (v: number) => money(v, currency, { compact: true }).replace(/\.00$/, "");
}

interface TipRow {
  label: string;
  value: string;
  color?: string;
  line?: boolean;
}

function TooltipBox({ title, rows }: { title?: string; rows: TipRow[] }) {
  return (
    <div className="min-w-[160px] rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-[var(--shadow-pop)]">
      {title && <div className="mb-1 text-muted">{title}</div>}
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 py-0.5">
          {r.color && <span className={clsx("shrink-0", r.line ? "h-0.5 w-3 rounded" : "h-2.5 w-2.5 rounded-sm")} style={{ background: r.color }} />}
          <span className="font-semibold text-ink tabular">{r.value}</span>
          <span className="text-muted">{r.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Wraps a row renderer as Recharts tooltip content (row = the hovered datum). */
function tip<T>(render: (row: T) => ReactNode) {
  return function TipContent(props: { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> }) {
    const row = props.active ? (props.payload?.[0]?.payload as T | undefined) : undefined;
    return row ? <>{render(row)}</> : null;
  };
}

/** Card body that toggles between a chart and its accessible table view. */
export function ChartFrame({ chart, table, legend, className }: { chart: ReactNode; table: ReactNode; legend?: ReactNode; className?: string }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">{legend}</div>
        <div className="flex rounded-full border border-line p-0.5" role="group" aria-label="Chart view">
          {(["chart", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={clsx("flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", view === v ? "bg-navy-800 text-white" : "text-muted hover:text-navy-800")}
            >
              {v === "chart" ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
              {v === "chart" ? "Chart" : "Table"}
            </button>
          ))}
        </div>
      </div>
      {view === "chart" ? chart : <div className="overflow-x-auto">{table}</div>}
    </div>
  );
}

export function LegendKey({ color, label, line, dashed }: { color: string; label: string; line?: boolean; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {dashed ? (
        <span className="w-4 border-t-[1.5px] border-dashed" style={{ borderColor: color }} />
      ) : (
        <span className={line ? "h-0.5 w-4 rounded" : "h-2.5 w-2.5 rounded-sm"} style={{ background: color }} />
      )}
      {label}
    </span>
  );
}

function SimpleTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted">
          {head.map((h, i) => (
            <th key={h} className={clsx("pb-2 font-medium", i > 0 && "text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className={clsx("py-2", j > 0 && "text-right tabular")}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------
// Expected vs actual vs forecast, against the budget
// ---------------------------------------------------------------------------

export function SpendComparisonChart({ actual, expected, forecast, budget, currency }: { actual: string; expected: string; forecast: string; budget: string; currency: string }) {
  const b = toNumber(budget);
  const data = [
    { key: "actual", name: "Actual (paid)", value: toNumber(actual), color: VIZ.emphasis },
    { key: "expected", name: "Expected", value: toNumber(expected), color: VIZ.mid },
    { key: "forecast", name: "Forecast", value: toNumber(forecast), color: VIZ.soft },
  ];
  const max = niceMax(Math.max(b, ...data.map((d) => d.value)) * 1.05);
  return (
    <ChartFrame
      legend={b > 0 ? <LegendKey color={VIZ.textSecondary} label={`Budget ${money(b, currency)}`} dashed /> : <span>No budget set</span>}
      chart={
        <div className="h-[200px]" role="img" aria-label={`Actual ${money(actual, currency)}, expected ${money(expected, currency)}, forecast ${money(forecast, currency)}, budget ${money(budget, currency)}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 8, right: 72, bottom: 0, left: 8 }} barCategoryGap="28%">
              <CartesianGrid horizontal={false} stroke={VIZ.grid} />
              <XAxis type="number" domain={[0, max]} ticks={[0, max / 4, max / 2, (3 * max) / 4, max]} tick={axisTick} tickFormatter={compactTick(currency)} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" tick={axisTick} width={96} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "rgba(34,58,102,0.05)" }}
                content={tip<(typeof data)[number]>((r) => (
                    <TooltipBox
                      rows={[
                        { label: r.name, value: money(r.value, currency), color: r.color },
                        ...(b > 0 ? [{ label: "of budget", value: `${Math.round((r.value / b) * 100)}%` }] : []),
                      ]}
                    />
                  ))}
              />
              <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false}>
                {data.map((d) => (
                  <Cell key={d.key} fill={d.color} />
                ))}
                <LabelList dataKey="value" position="right" formatter={(v: unknown) => shortMoney(Number(v), currency)} style={{ fill: VIZ.text, fontSize: 12, fontWeight: 600 }} />
              </Bar>
              {b > 0 && <ReferenceLine x={b} stroke={VIZ.textSecondary} strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain" />}
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      table={
        <SimpleTable
          head={["Measure", "Amount", "Of budget"]}
          rows={[...data.map((d) => [d.name, money(d.value, currency), b ? `${Math.round((d.value / b) * 100)}%` : "—"]), ["Budget", money(b, currency), b ? "100%" : "—"]]}
        />
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Daily paid spending with the recommended allowance
// ---------------------------------------------------------------------------

export function DailySpendChart({ daily, allowance, currency }: { daily: DailyPoint[]; allowance: string | null; currency: string }) {
  const all = daily.map((d) => ({ ...d, value: toNumber(d.amount), cum: toNumber(d.cumulative) }));
  // Flights and deposits paid before (or after) the trip dwarf a single day's spending, so they are
  // summarised above the chart instead of drawn as bars: the trip days stay comparable.
  const data = all.filter((d) => d.date !== null);
  const outside = all.filter((d) => d.date === null && d.value > 0);
  const a = allowance ? toNumber(allowance) : 0;
  return (
    <ChartFrame
      legend={
        <>
          <LegendKey color={VIZ.emphasis} label="Paid that day" />
          {a > 0 && <LegendKey color={VIZ.textSecondary} label={`Daily allowance ${money(a, currency)}`} dashed />}
          {outside.length > 0 && (
            <p className="basis-full text-xs text-muted" data-testid="daily-outside">
              {outside.map((d, i) => (
                <span key={d.label}>
                  {i > 0 && " · "}
                  Paid {d.label === "After trip" ? "after" : "before"} the trip{" "}
                  <span className="font-semibold text-navy-800 tabular">{money(d.value, currency)}</span>
                </span>
              ))}
              . Flights, deposits and bookings aren&apos;t drawn, so the trip days stay comparable.
            </p>
          )}
        </>
      }
      chart={
        <div className="h-[240px]" role="img" aria-label="Paid spending per trip day">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: 0 }} barCategoryGap="30%">
              <CartesianGrid vertical={false} stroke={VIZ.grid} />
              <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: VIZ.grid }} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={axisTick} tickFormatter={compactTick(currency)} axisLine={false} tickLine={false} width={64} />
              <Tooltip
                cursor={{ fill: "rgba(34,58,102,0.05)" }}
                content={tip<(typeof data)[number]>((r) => (
                    <TooltipBox
                      title={r.date ? `${r.label} · ${r.date}` : r.label}
                      rows={[
                        { label: "paid", value: money(r.value, currency), color: VIZ.emphasis },
                        { label: "running total", value: money(r.cum, currency) },
                      ]}
                    />
                  ))}
              />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                {data.map((d, i) => (
                  <Cell key={i} fill={d.date === null ? VIZ.soft : VIZ.emphasis} />
                ))}
              </Bar>
              {a > 0 && <ReferenceLine y={a} stroke={VIZ.textSecondary} strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain" />}
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      table={<SimpleTable head={["Day", "Date", "Paid", "Running total"]} rows={all.map((d) => [d.label, d.date ?? "—", money(d.value, currency), money(d.cum, currency)])} />}
    />
  );
}

// ---------------------------------------------------------------------------
// Cumulative paid spending against the budget
// ---------------------------------------------------------------------------

export function CumulativeChart({ daily, budget, currency }: { daily: DailyPoint[]; budget: string; currency: string }) {
  const data = daily.filter((d) => !d.is_future).map((d) => ({ label: d.label, cum: toNumber(d.cumulative) }));
  const b = toNumber(budget);
  if (data.length === 0) return <p className="py-10 text-center text-sm text-muted">The running total appears once the trip starts.</p>;
  return (
    <ChartFrame
      legend={
        <>
          <LegendKey color={VIZ.emphasis} label="Paid so far" line />
          {b > 0 && <LegendKey color={VIZ.textSecondary} label={`Budget ${money(b, currency)}`} dashed />}
        </>
      }
      chart={
        <div className="h-[240px]" role="img" aria-label="Running total of paid spending against the budget">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={VIZ.grid} />
              <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: VIZ.grid }} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={axisTick} tickFormatter={compactTick(currency)} axisLine={false} tickLine={false} width={64} domain={[0, (dataMax: number) => niceMax(Math.max(dataMax, b) * 1.05)]} />
              <Tooltip
                cursor={{ stroke: VIZ.axis, strokeWidth: 1 }}
                content={tip<(typeof data)[number]>((r) => (
                    <TooltipBox
                      title={r.label}
                      rows={[
                        { label: "paid so far", value: money(r.cum, currency), color: VIZ.emphasis, line: true },
                        ...(b > 0 ? [{ label: "budget left", value: money(b - r.cum, currency) }] : []),
                      ]}
                    />
                  ))}
              />
              <Area type="monotone" dataKey="cum" stroke={VIZ.emphasis} strokeWidth={2} fill={VIZ.emphasis} fillOpacity={0.1} dot={false} activeDot={{ r: 4, stroke: VIZ.surface, strokeWidth: 2 }} isAnimationActive={false} />
              {b > 0 && <ReferenceLine y={b} stroke={VIZ.textSecondary} strokeWidth={1.5} strokeDasharray="6 4" />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      }
      table={<SimpleTable head={["Day", "Paid so far", "Budget left"]} rows={data.map((d) => [d.label, money(d.cum, currency), b ? money(b - d.cum, currency) : "—"])} />}
    />
  );
}

// ---------------------------------------------------------------------------
// Category split (tall segmented bar) and ranked category meter list
// ---------------------------------------------------------------------------

/** White or near-black text, whichever has more contrast on `hex` (WCAG relative luminance). */
function readableOn(hex: string) {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.05 ? "#ffffff" : "#0b1426";
}

export function CategorySplitBar({ categories, currency }: { categories: CategoryTotal[]; currency: string }) {
  const total = categories.reduce((s, c) => s + toNumber(c.expected), 0);
  if (!total) return null;
  // <=6 parts: fold the tail into "Other" (gray).
  const sorted = [...categories].sort((a, b) => toNumber(b.expected) - toNumber(a.expected));
  const head = sorted.slice(0, 5);
  const tail = sorted.slice(5);
  const parts = [
    ...head.map((c) => ({ key: c.category, label: c.label, value: toNumber(c.expected), color: c.category === "OTHER" ? "#9a958c" : CATEGORY_MAP[c.category].color })),
    ...(tail.length ? [{ key: "REST", label: "Everything else", value: tail.reduce((s, c) => s + toNumber(c.expected), 0), color: "#9a958c" }] : []),
  ];
  return (
    <div>
      <div className="flex h-7 w-full gap-[2px]" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(", ")}>
        {parts.map((p) => {
          const pct = (p.value / total) * 100;
          return (
            <div key={p.key} className="group relative flex items-center overflow-visible rounded px-1.5" style={{ width: `${pct}%`, background: p.color }} tabIndex={0} role="img" aria-label={`${p.label}: ${money(p.value, currency)} (${Math.round(pct)}%)`}>
              {pct >= 9 && <span className="text-[11px] font-semibold" style={{ color: readableOn(p.color) }}>{Math.round(pct)}%</span>}
              <span className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden whitespace-nowrap rounded-lg border border-line bg-white px-2 py-1 text-xs text-ink shadow-[var(--shadow-pop)] group-hover:block group-focus:block">
                <span className="font-semibold tabular">{money(p.value, currency)}</span> <span className="text-muted">{p.label}</span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {parts.map((p) => (
          <LegendKey key={p.key} color={p.color} label={p.label} />
        ))}
      </div>
    </div>
  );
}

export function CategoryMeterList({ categories, currency, approx = false }: { categories: CategoryTotal[]; currency: string; /** Amounts were converted at today's rate: mark them ≈. */ approx?: boolean }) {
  const max = Math.max(...categories.map((c) => toNumber(c.expected)), 1);
  const m = (v: string | number) => `${approx ? "≈" : ""}${money(v, currency)}`;
  return (
    <ChartFrame
      legend={
        <>
          <LegendKey color={VIZ.emphasis} label="Paid" />
          <LegendKey color={VIZ.soft} label="Still to pay (pending + planned)" />
        </>
      }
      chart={
        <ul className="flex flex-col gap-3">
          {categories.map((c) => {
            const meta = CATEGORY_MAP[c.category];
            const Icon = meta.icon;
            const actual = toNumber(c.actual);
            const expected = toNumber(c.expected);
            return (
              <li key={c.category} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[1fr_auto]">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `${meta.color}1f`, color: meta.color }}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate">{c.label}</span>
                </span>
                <span className="relative flex h-3 items-center max-sm:order-3 max-sm:col-span-2" title={`${c.label}: ${m(actual)} paid of ${m(expected)} expected`}>
                  <span className="flex h-3 gap-[2px]" style={{ width: `${(expected / max) * 100}%` }}>
                    {actual > 0 && <span className="h-full rounded-l-[2px] rounded-r-[4px]" style={{ width: `${(actual / expected) * 100}%`, background: VIZ.emphasis }} />}
                    {expected - actual > 0.004 && <span className="h-full flex-1 rounded-r-[4px]" style={{ background: VIZ.soft, borderTopLeftRadius: actual > 0 ? 0 : 2, borderBottomLeftRadius: actual > 0 ? 0 : 2 }} />}
                  </span>
                </span>
                <span className="text-right tabular">
                  <span className="block font-semibold text-navy-900">{m(expected)}</span>
                  {expected - actual > 0.004 && <span className="block text-xs text-muted">{actual > 0 ? `${m(actual)} paid` : "nothing paid yet"}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      }
      table={
        <SimpleTable
          head={["Category", "Paid", "Expected", "Share", "Items"]}
          rows={categories.map((c) => [c.label, m(c.actual), m(c.expected), c.share ? `${c.share}%` : "—", c.count])}
        />
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Member contributions: personal share vs paid for the group
// ---------------------------------------------------------------------------

export function MemberContributionChart({ members, currency }: { members: MemberContribution[]; currency: string }) {
  const data = members.map((m) => ({ name: m.user.name, share: toNumber(m.personal_share), paid: toNumber(m.paid_for_group) }));
  const height = Math.max(160, data.length * 64 + 40);
  return (
    <ChartFrame
      legend={
        <>
          <LegendKey color={VIZ.series1} label="Personal share (what they consumed)" />
          <LegendKey color={VIZ.series2} label="Paid to vendors for the group" />
        </>
      }
      chart={
        <div style={{ height }} role="img" aria-label="Personal share and amount paid for the group, per member">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, bottom: 0, left: 8 }} barGap={2} barCategoryGap="24%">
              <CartesianGrid horizontal={false} stroke={VIZ.grid} />
              <XAxis type="number" tick={axisTick} tickFormatter={compactTick(currency)} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" tick={axisTick} width={88} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "rgba(34,58,102,0.05)" }}
                content={tip<(typeof data)[number]>((r) => (
                    <TooltipBox
                      title={r.name}
                      rows={[
                        { label: "personal share", value: money(r.share, currency), color: VIZ.series1 },
                        { label: "paid for group", value: money(r.paid, currency), color: VIZ.series2 },
                      ]}
                    />
                  ))}
              />
              <Bar dataKey="share" name="Personal share" fill={VIZ.series1} radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false}>
                <LabelList dataKey="share" position="right" formatter={(v: unknown) => shortMoney(Number(v), currency)} style={{ fill: VIZ.text, fontSize: 11 }} />
              </Bar>
              <Bar dataKey="paid" name="Paid for group" fill={VIZ.series2} radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false}>
                <LabelList dataKey="paid" position="right" formatter={(v: unknown) => shortMoney(Number(v), currency)} style={{ fill: VIZ.text, fontSize: 11 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      table={
        <SimpleTable
          head={["Member", "Personal share", "Paid for group", "Fronted for others", "Net balance"]}
          rows={members.map((m) => [m.user.name, money(m.personal_share, currency), money(m.paid_for_group, currency), money(m.paid_on_behalf_of_others, currency), money(m.net_balance, currency, { sign: true })])}
        />
      }
    />
  );
}
