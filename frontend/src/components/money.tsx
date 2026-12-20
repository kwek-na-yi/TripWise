"use client";

import { clsx } from "clsx";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { describeConversion, formatRate, primaryDisplay, type TransactionRate } from "@/lib/currency-display";
import { formatDate, money } from "@/lib/format";
import { useDisplayMode, useReferenceRate } from "@/lib/rates";

export interface MoneyProps {
  amount: string | number | null | undefined;
  currency: string;
  /** The rate this transaction actually used, if any (preferred over reference rates). */
  rate?: TransactionRate | null;
  compact?: boolean;
  sign?: boolean;
  /** Set false to render plain text without a home-currency equivalent. */
  convert?: boolean;
  /**
   * Set false inside something already clickable (a notification row, a link): the amount is
   * shown the same way, with the details in a plain tooltip, but it is not its own focus stop,
   * which would nest one control inside another.
   */
  interactive?: boolean;
  className?: string;
}

const TOOLTIP_W = 248;

/**
 * The one way TripWise shows money. With the global currency toggle on SGD (the
 * default), foreign amounts show their approximate SGD value first; on "Local" they
 * show the original amount. Either way, hover, focus or tap reveals the other figure,
 * the rate used, its date and whether it is historical, a reference rate or manual.
 * With no rate available the original amount is shown; nothing is invented.
 */
export function Money({ amount, currency, rate, compact, sign, convert = true, interactive = true, className }: MoneyProps) {
  const { home } = useDisplayMode();
  const foreign = convert && currency !== home;
  const text = money(amount, currency, { compact, sign });

  if (!foreign) {
    return <span className={clsx("tabular whitespace-nowrap", className)}>{text}</span>;
  }
  return <ForeignMoney text={text} amount={amount} currency={currency} home={home} rate={rate} compactFlag={compact} signFlag={sign} interactive={interactive} className={className} />;
}

function ForeignMoney({ text, amount, currency, home, rate, compactFlag, signFlag, interactive, className }: { text: string; amount: MoneyProps["amount"]; currency: string; home: string; rate?: TransactionRate | null; compactFlag?: boolean; signFlag?: boolean; interactive: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; arrow: number; placement: "top" | "bottom" } | null>(null);
  const trigger = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const { mode } = useDisplayMode();
  // A stored SAMPLE rate still looks up today's rate, which replaces it when live (describeConversion).
  const usesOwnRate = !!rate && rate.to === home && rate.source !== "IDENTITY" && rate.source !== "SAMPLE" && !!rate.value;
  // In SGD mode the rate is needed to render at all; in local mode only when the tooltip opens.
  const reference = useReferenceRate(currency, (mode === "home" || open) && !usesOwnRate);
  const c = describeConversion({ amount, currency, home, transactionRate: rate, referenceRate: reference });
  const showConverted = primaryDisplay(mode, c) === "converted";
  const convertedText = c.converted !== null ? money(c.converted, home, { compact: compactFlag, sign: signFlag }) : null;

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
  const shown = showConverted && convertedText ? convertedText : text;
  const label = showConverted && converted ? `Approximately ${converted}, originally ${text}` : `${text}${converted ? `, approximately ${converted}` : ""}`;

  if (!interactive) {
    return (
      <span className={clsx("tabular whitespace-nowrap", className)} title={label} data-money-currency={currency}>
        {showConverted && <span className="mr-0.5 text-[0.85em] font-normal opacity-70">≈</span>}
        {shown}
      </span>
    );
  }

  return (
    <>
      <span
        ref={trigger}
        tabIndex={0}
        role="button"
        aria-describedby={open ? id : undefined}
        aria-label={`${label}. Show conversion details`}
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
        {showConverted && <span className="mr-0.5 text-[0.85em] font-normal opacity-70">≈</span>}
        {shown}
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
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-navy-300">{showConverted ? "Original amount" : "Approximately"}</div>
                <div className="tabular text-lg font-semibold leading-7">{showConverted ? text : converted}</div>
                {showConverted && <div className="tabular text-xs text-navy-200">≈ {converted} in {home}</div>}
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

/**
 * The rate an expense actually used, in the shape <Money> expects. Prefers the rate into
 * the home currency (SGD) recorded with the expense, so SGD views stay historical.
 */
export function expenseRate(
  e: { exchange_rate: string; rate_source: string; rate_as_of?: string | null; home_currency?: string; home_rate?: string | null; home_rate_source?: string; home_rate_as_of?: string | null },
  tripBase: string,
): TransactionRate {
  if (e.home_rate && e.home_currency) return { value: e.home_rate, to: e.home_currency, source: e.home_rate_source || null, asOf: e.home_rate_as_of ?? null };
  return { value: e.exchange_rate, to: tripBase, source: e.rate_source, asOf: e.rate_as_of ?? null };
}
