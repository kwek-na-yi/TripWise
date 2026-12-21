/**
 * Pure logic behind the dual-currency display (no React, no I/O), so it can be
 * unit-tested directly. Rules:
 *  - The original amount and currency are always the primary display.
 *  - A transaction's own stored rate into the home currency is preferred
 *    ("historical"); otherwise a clearly labelled reference rate is used.
 *  - No rate → no conversion. Nothing is estimated or invented.
 *  - Amounts already in the home currency are never "converted".
 */

export type RateSource = "IDENTITY" | "PROVIDER" | "SAMPLE" | "MANUAL" | string;

/** The rate a transaction actually used: 1 unit of its currency = `value` units of `to`. */
export interface TransactionRate {
  value: string | number;
  to: string;
  source?: RateSource | null;
  asOf?: string | null;
}

/** A reference rate looked up now: 1 unit of the currency = `rate` home units. */
export interface ReferenceRate {
  rate: string | number;
  source: RateSource;
  as_of: string | null;
  is_sample: boolean;
}

export type ConversionKind = "same" | "historical" | "reference" | "unavailable" | "loading";

export interface Conversion {
  kind: ConversionKind;
  home: string;
  /** Converted amount in the home currency (null when not converted). */
  converted: number | null;
  /** 1 unit of the original currency in home currency. */
  rate: number | null;
  source: RateSource | null;
  asOf: string | null;
  isSample: boolean;
  /** Short, user-facing description of where the rate came from. */
  label: string;
}

function toNum(v: string | number | null | undefined) {
  if (v === null || v === undefined || v === "") return NaN;
  return typeof v === "number" ? v : Number(v);
}

export function describeConversion(args: {
  amount: string | number | null | undefined;
  currency: string;
  home: string;
  transactionRate?: TransactionRate | null;
  /** undefined = still loading; null = no rate available. */
  referenceRate?: ReferenceRate | null;
}): Conversion {
  const { currency, home, transactionRate, referenceRate } = args;
  const amount = toNum(args.amount);
  const empty = { converted: null, rate: null, source: null, asOf: null, isSample: false };

  if (currency === home) return { kind: "same", home, ...empty, label: "" };

  // A sample rate stored with an expense (seed/offline data) was never a real rate: once a live
  // rate is known, use that, so the row agrees with the totals instead of showing a second figure.
  const liveReference = !!referenceRate && !referenceRate.is_sample && toNum(referenceRate.rate) > 0;
  const storedIsPlaceholder = transactionRate?.source === "SAMPLE" && liveReference;

  // 1) The transaction's own rate, when it converts straight into the home currency.
  if (transactionRate && transactionRate.to === home && transactionRate.source !== "IDENTITY" && !storedIsPlaceholder) {
    const rate = toNum(transactionRate.value);
    if (Number.isFinite(rate) && rate > 0 && Number.isFinite(amount)) {
      const source = transactionRate.source ?? null;
      return {
        kind: "historical",
        home,
        converted: amount * rate,
        rate,
        source,
        asOf: transactionRate.asOf ?? null,
        isSample: source === "SAMPLE",
        label: source === "MANUAL" ? "Manual rate entered for this expense" : source === "SAMPLE" ? "Rate recorded with this expense (sample data)" : "Rate recorded with this expense",
      };
    }
  }

  // 2) A reference rate (today's provider/sample rate, or the user's own override).
  if (referenceRate === undefined) return { kind: "loading", home, ...empty, label: "Looking up rate…" };
  const rate = referenceRate ? toNum(referenceRate.rate) : NaN;
  if (!referenceRate || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(amount)) {
    return { kind: "unavailable", home, ...empty, label: `No ${home} rate available for ${currency}` };
  }
  const source = referenceRate.source;
  return {
    kind: "reference",
    home,
    converted: amount * rate,
    rate,
    source,
    asOf: referenceRate.as_of,
    isSample: referenceRate.is_sample,
    label: source === "MANUAL" ? "Your manual rate" : referenceRate.is_sample ? "Reference rate · sample data, not live" : "Reference rate",
  };
}

/**
 * An amount converted at a reference rate, unrounded. Formatting rounds it once, exactly as a
 * single converted amount does, so a total shows the same cents on every page. Rounding here
 * first would round twice: 47,000 × 0.039325 = 1848.2749999… would read 1,848.28 here and
 * 1,848.27 where the same amount is converted directly.
 */
export function scaleAmount(value: string | number, rate: number): string {
  return String(toNum(value) * rate);
}

/** "1 TWD = 0.04174 SGD": 4 significant digits keeps small rates readable. */
export function formatRate(rate: number, from: string, to: string) {
  const shown = rate >= 1000 ? Math.round(rate).toLocaleString("en") : Number(rate.toPrecision(4)).toLocaleString("en", { maximumSignificantDigits: 4 });
  return `1 ${from} = ${shown} ${to}`;
}

export type DisplayMode = "home" | "local";

/**
 * Which amount to show first. "local" always shows the original amount. "home" shows the
 * home-currency (SGD) equivalent when a rate is known, and otherwise falls back to the
 * original rather than inventing a figure.
 */
export function primaryDisplay(mode: DisplayMode, c: Conversion): "original" | "converted" {
  if (mode !== "home") return "original";
  return (c.kind === "historical" || c.kind === "reference") && c.converted !== null ? "converted" : "original";
}

/** Round amounts worth looking up for a rate: S$1, 5, 10… for SGD→TWD; NT$10, 50, 100… for TWD→SGD. */
export function referenceSteps(rate: number): number[] {
  const scale = rate > 0 && rate < 1 ? 10 ** Math.floor(Math.log10(1 / rate)) : 1;
  return [1, 5, 10, 20, 50, 100, 500].map((n) => n * scale);
}
