"use client";

import Link from "next/link";
import { clsx } from "clsx";
import { Check, ChevronRight } from "lucide-react";

export interface SetupStep {
  key: string;
  title: string;
  detail: string;
  href: string;
  done: boolean;
}

/**
 * "What do I do next?" for a trip that is still being set up. Each step is ticked from real
 * trip data (members, saved places, planned activities, budget); the card disappears once all
 * are done, so it never nags an organised group.
 */
export function GetStarted({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const next = steps.find((s) => !s.done)!;
  return (
    <section aria-labelledby="get-started-title" className="rounded-[var(--radius-card)] border border-navy-200 bg-gradient-to-br from-navy-50 to-white p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="get-started-title" className="text-[15px] font-semibold text-navy-900">
          Get your trip ready
        </h2>
        <span className="text-xs font-medium text-muted">
          {done} of {steps.length} done
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-navy-100" role="progressbar" aria-label="Trip setup" aria-valuenow={done} aria-valuemin={0} aria-valuemax={steps.length}>
        <div className="h-full rounded-full bg-navy-700 transition-[width]" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.key}>
            <Link
              href={s.href}
              className={clsx(
                "group flex h-full items-start gap-3 rounded-xl border p-3 transition-colors",
                s.done ? "border-transparent bg-white/60" : s === next ? "border-navy-300 bg-white shadow-[var(--shadow-card)] hover:border-navy-500" : "border-line bg-white hover:border-navy-300",
              )}
            >
              <span className={clsx("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", s.done ? "bg-success text-white" : s === next ? "bg-navy-900 text-white" : "bg-navy-100 text-navy-800")}>
                {s.done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={clsx("block text-sm font-semibold", s.done ? "text-muted line-through decoration-1" : "text-navy-900")}>
                  {s.title}
                  {s.done && <span className="sr-only"> (done)</span>}
                </span>
                {!s.done && <span className="mt-0.5 block text-xs leading-5 text-slate-600">{s.detail}</span>}
              </span>
              {!s.done && <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-navy-400 transition-transform group-hover:translate-x-0.5" aria-hidden />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
