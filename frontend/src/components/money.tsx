"use client";

import { clsx } from "clsx";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { describeConversion, formatRate, type TransactionRate } from "@/lib/currency-display";
import { formatDate, money } from "@/lib/format";
import { useHomeCurrency, useReferenceRate } from "@/lib/rates";

export interface MoneyProps {
  amount: string | number | null | undefined;
  currency: string;
  /** The rate this transaction actually used, if any (preferred over reference rates). */
  rate?: TransactionRate | null;
  compact?: boolean;
  sign?: boolean;
  /** Set false to render plain text without a home-currency equivalent. */
  convert?: boolean;
  className?: string;
}

const TOOLTIP_W = 248;

/**
 * The one way TripWise shows money. The original amount and currency are always
 * the primary display; for foreign amounts, hover, focus or tap reveals the
 * approximate home-currency (default SGD) equivalent, the rate used, its date
 * and whether it is historical, a reference rate or a manual override.
 */
export function Money({ amount, currency, rate, compact, sign, convert = true, className }: MoneyProps) {
  const home = useHomeCurrency();
  const foreign = convert && currency !== home;
  const text = money(amount, currency, { compact, sign });

  if (!foreign) {
    return <span className={clsx("tabular whitespace-nowrap", className)}>{text}</span>;
  }
  return <ForeignMoney text={text} amount={amount} currency={currency} home={home} rate={rate} className={className} />;
}

function ForeignMoney({ text, amount, currency, home, rate, className }: { text: string; amount: MoneyProps["amount"]; currency: string; home: string; rate?: TransactionRate | null; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; arrow: number; placement: "top" | "bottom" } | null>(null);
  const trigger = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const usesOwnRate = !!rate && rate.to === home && rate.source !== "IDENTITY";
  const reference = useReferenceRate(currency, open && !usesOwnRate);
  const c = describeConversion({ amount, currency, home, transactionRate: rate, referenceRate: reference });

  const place = useCallback(() => {
    const el = trigger.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const h = tip.current?.offsetHeight ?? 120;
    const placement = r.top > h + 16 ? "top" : "bottom";
    const left = Math.min(Math.max(8, r.left + r.width / 2 - TOOLTIP_W / 2), window.innerWidth - TOOLTIP_W - 8);
    const arrow = Math.max(12, Math.min(TOOLTIP_W - 22, r.left + r.width / 2 - left - 5));
    setPos({ top: placement === "top" ? r.top - h - 8 : r.bottom + 8, left, arrow, placement });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, c.kind]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      if (!trigger.current?.contains(e.target as Node) && !tip.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  const show = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(true), 120);
  };
  const hide = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (!pinned) setOpen(false);
  };

  const converted = c.converted !== null ? money(c.converted, home) : null;
  const srText = converted ? `, approximately ${converted}` : "";

  return (
    <>
      <span
        ref={trigger}
        tabIndex={0}
        role="button"
        aria-describedby={open ? id : undefined}
        aria-label={`${text}${srText}. Show ${home} equivalent`}
        data-money-currency={currency}
        className={clsx(
          "tabular cursor-help whitespace-nowrap rounded-[3px] underline decoration-navy-300/70 decoration-dotted decoration-1 underline-offset-[3px] outline-none transition-colors hover:decoration-navy-500 focus-visible:bg-navy-100 focus-visible:ring-2 focus-visible:ring-navy-400",
          className,
        )}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={() => setOpen(true)}
        onBlur={() => !pinned && setOpen(false)}
        onClick={(e) => {
          // Tap/click toggles (mobile) without triggering a surrounding link.
          e.preventDefault();
          e.stopPropagation();
          setPinned((p) => !p || !open);
          setOpen((o) => !o || !pinned);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setPinned(true);
            setOpen(true);
          }
        }}
      >
        {text}
      </span>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: TOOLTIP_W }}
            className="pointer-events-auto fixed z-[70] rounded-xl bg-navy-900 px-3.5 py-3 text-left text-white shadow-[var(--shadow-pop)] animate-fade-in"
            onMouseEnter={() => hoverTimer.current && clearTimeout(hoverTimer.current)}
            onMouseLeave={hide}
          >
            {c.kind === "loading" ? (
              <div className="text-[13px] text-navy-200">Looking up {home} rate…</div>
            ) : c.kind === "unavailable" ? (
              <>
                <div className="text-[13px] font-semibold">No conversion</div>
                <div className="mt-0.5 text-xs leading-5 text-navy-200">{c.label}. The original amount is shown.</div>
              </>
            ) : (
              <>
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-navy-300">Approximately</div>
                <div className="tabular text-lg font-semibold leading-7">{converted}</div>
                <dl className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs leading-5">
                  <div className="flex justify-between gap-3">
                    <dt className="text-navy-300">Rate</dt>
                    <dd className="tabular text-right">{formatRate(c.rate!, currency, home)}</dd>
                  </div>
                  {c.asOf && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-navy-300">{c.source === "MANUAL" && c.kind === "historical" ? "Entered" : "As of"}</dt>
                      <dd className="text-right">{formatDate(c.asOf)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-navy-300">Type</dt>
                    <dd className={clsx("text-right", c.isSample && "text-peach-200")}>{c.label}</dd>
                  </div>
                </dl>
              </>
            )}
            <span
              aria-hidden="true"
              className={clsx("absolute h-2.5 w-2.5 rotate-45 bg-navy-900", pos?.placement === "bottom" ? "-top-1" : "-bottom-1")}
              style={{ left: pos?.arrow ?? TOOLTIP_W / 2 }}
            />
          </div>,
          document.body,
        )}
    </>
  );
}

/** Convenience: the rate stored on an expense, in the shape <Money> expects. */
export function expenseRate(e: { exchange_rate: string; rate_source: string; rate_as_of?: string | null }, tripBase: string): TransactionRate {
  return { value: e.exchange_rate, to: tripBase, source: e.rate_source, asOf: e.rate_as_of ?? null };
}
