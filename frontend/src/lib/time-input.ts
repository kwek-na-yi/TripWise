/**
 * Natural time and duration entry. Pure functions (no React) so they are unit-tested.
 *
 * Times are "HH:MM" (24-hour) strings, as the API stores them. People can type them the way they
 * say them: "7am", "7:30 pm", "730pm", "12:30am", "19:30", "noon", "midnight".
 */

export interface ParsedTime {
  h: number;
  m: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function toHHMM(t: ParsedTime): string {
  return `${pad(t.h)}:${pad(t.m)}`;
}

/** Parse what a person typed into a 24-hour time, or null if it isn't a valid time. */
export function parseTime(input: string): ParsedTime | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/\./g, ":");
  if (!s) return null;
  if (s === "noon" || s === "midday") return { h: 12, m: 0 };
  if (s === "midnight") return { h: 0, m: 0 };
  const match = s.match(/^(\d{1,2})(?::?(\d{2}))?\s*(a|am|p|pm)?$/);
  if (!match) return null;
  let h = Number(match[1]);
  const m = match[2] ? Number(match[2]) : 0;
  const suffix = match[3];
  // "730" or "1930" without a colon: the regex already split hour and minutes.
  if (m > 59) return null;
  if (suffix) {
    if (h < 1 || h > 12) return null;
    const pm = suffix.startsWith("p");
    if (h === 12) h = pm ? 12 : 0;
    else if (pm) h += 12;
  } else if (h > 23) {
    return null;
  }
  return { h, m };
}

/** "19:30" -> "7:30 PM"; "00:00" -> "12:00 AM". */
export function formatTime12(hhmm: string | null | undefined): string {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "";
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${suffix}`;
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function fromMinutes(total: number): { time: string; dayOffset: number } {
  const dayOffset = Math.floor(total / 1440);
  const m = ((total % 1440) + 1440) % 1440;
  return { time: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, dayOffset };
}

/** End of an activity, which may fall on a later day. */
export function endOf(start: string, durationMinutes: number): { time: string; dayOffset: number } {
  return fromMinutes(minutesOf(start) + durationMinutes);
}

/**
 * Duration from a start and an end time. An end at or before the start means the next day
 * (7:00 PM → 2:00 AM is 7 hours).
 */
export function durationBetween(start: string, end: string): number {
  const d = minutesOf(end) - minutesOf(start);
  return d > 0 ? d : d + 1440;
}

/** Parse "90", "90m", "1h", "1.5h", "1h 30m", "1:30", "2 hours", "45 min" into minutes. */
export function parseDuration(input: string): number | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  // "1d 2h 30m", "2 days": whole days first, then the usual forms for the rest.
  const days = s.match(/^(\d+)\s*(?:d|day|days)\b\s*(.*)$/);
  if (days) {
    s = days[2].trim();
    const rest = s ? parseDuration(s) : 0;
    return rest == null ? null : Number(days[1]) * 1440 + rest;
  }
  let m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  m = s.match(/^(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes)?$/);
  if (m) return m[2] || !s.includes(".") ? Math.round(Number(m[1])) : null;
  m = s.match(/^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes)?)?$/);
  if (m && (m[1] || m[2])) return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0));
  return null;
}
