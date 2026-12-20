const CURRENCY_SYMBOLS: Record<string, string> = {
  SGD: "S$",
  TWD: "NT$",
  USD: "US$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  KRW: "₩",
  MYR: "RM",
  THB: "฿",
  AUD: "A$",
  HKD: "HK$",
  CNY: "CN¥",
  IDR: "Rp",
  VND: "₫",
  PHP: "₱",
  INR: "₹",
  NZD: "NZ$",
  CAD: "C$",
  CHF: "CHF ",
};

export function currencySymbol(code: string) {
  return CURRENCY_SYMBOLS[code] ?? `${code} `;
}

export function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  return typeof value === "number" ? value : Number(value);
}

/** Currencies without minor units in everyday use (ISO 4217 exponent 0). */
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "IDR", "CLP", "ISK", "HUF"]);

export function currencyDecimals(code: string) {
  return ZERO_DECIMAL.has(code) ? 0 : 2;
}

/** Format a money value. Values arrive from the API as decimal strings. */
export function money(value: string | number | null | undefined, currency = "SGD", opts: { compact?: boolean; sign?: boolean } = {}) {
  const n = toNumber(value);
  const abs = Math.abs(n);
  const digits = currencyDecimals(currency);
  const formatted = opts.compact && abs >= 10000
    ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(abs)
    : abs.toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const sign = n < 0 ? "−" : opts.sign && n > 0 ? "+" : "";
  return `${sign}${currencySymbol(currency)}${formatted}`;
}

export function percent(value: string | number | null | undefined, digits = 0) {
  return `${toNumber(value).toFixed(digits)}%`;
}

let displayZone: string | undefined;

/**
 * The signed-in person's time zone from Settings. Moments in time (chat messages, "as of",
 * activity) are shown in it; calendar dates like a trip's "2026-12-21" never shift. An unknown
 * zone is ignored, which leaves the device's own zone.
 */
export function setDisplayTimeZone(tz: string | null | undefined) {
  displayZone = undefined;
  if (!tz) return;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    displayZone = tz;
  } catch {
    /* not a zone this browser knows */
  }
}

const inZone = (): Intl.DateTimeFormatOptions => (displayZone ? { timeZone: displayZone } : {});

export function formatDate(value: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!value) return "—";
  if (value.length === 10) return new Date(`${value}T00:00:00`).toLocaleDateString("en-SG", opts);
  return new Date(value).toLocaleDateString("en-SG", { ...inZone(), ...opts });
}

export function formatShortDate(value: string | null | undefined) {
  return formatDate(value, { day: "numeric", month: "short" });
}

export function formatDateRange(start: string, end: string) {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  const sameYear = s.getFullYear() === e.getFullYear();
  const startStr = s.toLocaleDateString("en-SG", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  const endStr = e.toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" });
  return `${startStr} – ${endStr}`;
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-SG", { ...inZone(), day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** Accepts a clock time ("08:30" / "08:30:00") or a full ISO datetime. */
export function formatTime(value: string | null | undefined) {
  if (!value) return "";
  if (value.includes("T")) return new Date(value).toLocaleTimeString("en-SG", { ...inZone(), hour: "numeric", minute: "2-digit" });
  const [h, m] = value.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString("en-SG", { hour: "numeric", minute: "2-digit" });
}

export function timeAgo(value: string) {
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return formatShortDate(value);
}

export function minutesToLabel(mins: number): string {
  if (mins < 60) return `${mins} min`;
  if (mins >= 1440) {
    const d = Math.floor(mins / 1440);
    const rest = mins % 1440;
    return `${d}d${rest ? ` ${minutesToLabel(rest)}` : ""}`;
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function initials(name: string) {
  return name
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

/** The hour of day (0–23) now, in the chosen time zone. */
export function currentHour(now = new Date()) {
  if (!displayZone) return now.getHours();
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: displayZone, hour: "numeric", hourCycle: "h23" }).format(now));
}

export function todayISO() {
  if (displayZone) return new Intl.DateTimeFormat("en-CA", { timeZone: displayZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** "1 day", "3 days". */
export function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}
