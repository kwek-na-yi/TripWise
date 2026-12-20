/** A piece of server-written text: plain words, or an amount the server wrote as "1,200.00 TWD". */
export type TextPart = { text: string } | { amount: string; currency: string };

// "1,200.00 TWD", "1200 TWD", "-35.50 SGD"; the code must be a currency the app knows, so words
// like "DAY" or "ETA" are never mistaken for money.
const AMOUNT = /(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s([A-Z]{3})\b/g;

/** `codes`: the currencies the app knows (see lib/currencies.ts). */
export function splitMoneyText(text: string, codes: ReadonlySet<string>): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(AMOUNT)) {
    if (!codes.has(m[2])) continue;
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ amount: m[1].replace(/,/g, ""), currency: m[2] });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
