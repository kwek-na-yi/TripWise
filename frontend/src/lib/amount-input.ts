/**
 * Tidies what someone types into a money field, keeping it a valid amount as they go:
 * - a lone comma with at most 2 digits after it is a decimal comma ("12,50" → "12.50"; many phone
 *   keyboards show "," for decimals). It turns into "." as soon as it's typed, so the field shows
 *   which it became. Other commas are thousands separators (a pasted "1,200" → "1200");
 * - only one decimal point, at most `decimals` places, and at most `maxWhole` whole digits
 *   (the server stores 14 digits with 2 decimals);
 * - anything that isn't a digit is dropped.
 */
export function cleanAmount(raw: string, decimals = 2, maxWhole = 12): string {
  let s = raw.replace(/[^0-9.,]/g, "");
  if (!s.includes(".") && /^[0-9]*,[0-9]{0,2}$/.test(s)) s = s.replace(",", ".");
  s = s.replace(/,/g, "");
  const dot = s.indexOf(".");
  let whole = dot < 0 ? s : s.slice(0, dot);
  whole = whole.replace(/^0+(?=\d)/, "").slice(0, maxWhole);
  if (dot < 0 || decimals === 0) return whole;
  const frac = s.slice(dot + 1).replace(/\./g, "").slice(0, decimals);
  return `${whole || "0"}.${frac}`;
}
