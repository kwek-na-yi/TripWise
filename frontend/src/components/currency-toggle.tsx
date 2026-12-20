"use client";

import { clsx } from "clsx";
import { currencySymbol } from "@/lib/format";
import { useDisplayMode } from "@/lib/rates";
import { rovingKeyDown, rovingTabIndex } from "@/lib/roving";

/**
 * The single, global currency switch: SGD (home) first, or each amount's local/original
 * currency. The choice is remembered and applies on every page.
 */
export function CurrencyToggle({ local, className, size = "md" }: { local?: string | null; className?: string; size?: "sm" | "md" }) {
  const { mode, setMode, home } = useDisplayMode();
  const sameAsHome = local && local === home;
  const options = [
    { value: "home" as const, label: `${currencySymbol(home)} ${home}` },
    { value: "local" as const, label: local && !sameAsHome ? `${currencySymbol(local)} ${local}` : "Local" },
  ];
  return (
    <div className={clsx("inline-flex items-center gap-2", className)}>
      <span className="sr-only sm:not-sr-only sm:text-xs sm:font-medium sm:text-muted">Show amounts in</span>
      <div role="radiogroup" aria-label="Show amounts in" onKeyDown={rovingKeyDown} className="inline-flex rounded-full border border-line bg-white p-0.5 shadow-[var(--shadow-card)]">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={mode === o.value}
            tabIndex={rovingTabIndex(mode === o.value)}
            onClick={() => setMode(o.value)}
            title={o.value === "home" ? `Approximate ${home} values, using each expense's recorded rate where available` : "Original amounts in the currency they were spent in"}
            className={clsx(
              "rounded-full font-semibold transition-colors",
              size === "sm" ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs",
              mode === o.value ? "bg-navy-900 text-white" : "text-slate-600 hover:text-navy-900",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
