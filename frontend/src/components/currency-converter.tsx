"use client";

import { clsx } from "clsx";
import { ArrowLeftRight, Info } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/data";
import { Input, Select } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import { currencySymbol, formatDateTime, money } from "@/lib/format";
import type { Conversion } from "@/lib/types";
import { cleanAmount } from "@/lib/amount-input";
import { referenceSteps } from "@/lib/currency-display";

export function sourceLabel(c: Pick<Conversion, "source" | "is_sample">) {
  if (c.source === "MANUAL") return { label: "Your manual rate", tone: "navy" as const };
  if (c.source === "IDENTITY") return { label: "Same currency", tone: "neutral" as const };
  if (c.is_sample) return { label: "Sample rate · development data", tone: "warning" as const };
  return { label: "Daily rate", tone: "success" as const };
}

export function CurrencyConverter({ compact = false, defaultTo = "TWD", onConverted }: { compact?: boolean; defaultTo?: string; onConverted?: (c: Conversion) => void }) {
  const { user } = useAuth();
  const home = user?.profile.home_currency ?? "SGD";
  const [from, setFrom] = useState(home);
  const [to, setTo] = useState(defaultTo === home ? "USD" : defaultTo);
  const [amount, setAmount] = useState("100");
  const [result, setResult] = useState<Conversion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const valid = amount !== "" && !Number.isNaN(Number(amount)) && Number(amount) >= 0;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      if (!valid) {
        setError("Enter a positive amount.");
        return;
      }
      setLoading(true);
      try {
        const res = await api<Conversion>("/currencies/convert", { query: { from, to, amount }, signal: ctrl.signal });
        setResult(res);
        setError(null);
        onConverted?.(res);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError(e instanceof ApiError ? e.message : "Conversion failed");
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [from, to, amount, onConverted]);

  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  const label = result ? sourceLabel(result) : null;

  return (
    <div className={clsx("@container flex flex-col", compact ? "gap-3" : "gap-5")}>
      {/* Side by side only when the card is wide enough to show "TWD — New Taiwan Dollar" whole. */}
      <div className={clsx("grid items-end gap-3", compact ? "grid-cols-[1fr_auto_1fr]" : "@lg:grid-cols-[1fr_auto_1fr]")}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`from-${compact}`} className="text-xs font-medium text-muted">
            From
          </label>
          <Select id={`from-${compact}`} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Source currency">
            {COMMON_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {compact ? c.code : `${c.code} — ${c.name}`}
              </option>
            ))}
          </Select>
        </div>
        <button onClick={swap} type="button" className="mb-0.5 flex h-10 w-10 items-center justify-center self-end rounded-full border border-line bg-white text-navy-700 transition hover:rotate-180 hover:bg-navy-50" aria-label="Swap currencies">
          <ArrowLeftRight className="h-4 w-4" />
        </button>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`to-${compact}`} className="text-xs font-medium text-muted">
            To
          </label>
          <Select id={`to-${compact}`} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Destination currency">
            {COMMON_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {compact ? c.code : `${c.code} — ${c.name}`}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`amount-${compact}`} className="text-xs font-medium text-muted">
          Amount ({currencySymbol(from).trim()})
        </label>
        <Input id={`amount-${compact}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(cleanAmount(e.target.value))} className="tabular text-base" invalid={!!error} />
      </div>
      <div className={clsx("rounded-2xl bg-navy-900 text-white", compact ? "p-4" : "p-6")} aria-live="polite">
        <div className="text-xs text-navy-200">{money(amount || 0, from)} equals</div>
        <div className={clsx("mt-1 font-semibold tabular tracking-tight", compact ? "text-2xl" : "text-4xl", loading && "opacity-60")}>{error ? "—" : result ? money(result.converted, to) : "…"}</div>
        {result && !error && (
          <div className="mt-2 text-xs text-navy-200 tabular">
            1 {from} = {Number(result.rate).toLocaleString("en", { maximumFractionDigits: 6 })} {to} · 1 {to} = {Number(result.inverse_rate).toLocaleString("en", { maximumFractionDigits: 6 })} {from}
          </div>
        )}
        {error && <div className="mt-2 text-xs text-danger-soft">{error}</div>}
      </div>
      {!compact && result && !error && result.source !== "IDENTITY" && (
        <div className="grid gap-3 @md:grid-cols-2">
          {([
            [from, to, Number(result.rate)],
            [to, from, Number(result.inverse_rate)],
          ] as const).map(([a, b, r]) => (
            <div key={a}>
              <p id={`ref-${a}-${b}`} className="pb-1.5 text-xs font-medium text-muted">
                Quick reference · {a} → {b}
              </p>
              <div className="overflow-hidden rounded-xl border border-line">
                <table aria-labelledby={`ref-${a}-${b}`} className="w-full text-sm tabular">
                  <thead className="sr-only">
                    <tr>
                      <th scope="col">{a}</th>
                      <th scope="col">{b}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {referenceSteps(r).map((n) => (
                      <tr key={n} className="odd:bg-navy-50/50">
                        <th scope="row" className="px-3 py-1.5 text-left font-medium text-navy-900">{money(n, a)}</th>
                        <td className="px-3 py-1.5 text-right text-ink">{money(n * r, b)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
      {result && label && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={label.tone}>{label.label}</Badge>
          {result.as_of && <span>Rate as of {formatDateTime(result.as_of)}</span>}
          {result.is_sample && (
            <span className="inline-flex items-center gap-1">
              <Info className="h-3 w-3" /> Not live — for planning only.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
