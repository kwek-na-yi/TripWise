"use client";

import { clsx } from "clsx";
import { Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { minutesToLabel } from "@/lib/format";
import { formatTime12, parseDuration, parseTime, toHHMM } from "@/lib/time-input";
import { Input } from "./form";
import { rovingKeyDown } from "@/lib/roving";

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 15, 30, 45];

/**
 * A time you can type naturally ("7pm", "12:30am", "19:30") or pick from a small grid.
 * `onChange(value, valid)`: value is "HH:MM", "" when cleared, or the last valid value while the
 * text can't be read yet (then `valid` is false, so forms can block saving).
 */
export function TimeField({
  id,
  value,
  onChange,
  placeholder = "e.g. 7:30pm",
  invalid,
  className,
  "aria-describedby": describedBy,
}: {
  id: string;
  value: string;
  onChange: (value: string, valid: boolean) => void;
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  "aria-describedby"?: string;
}) {
  const [text, setText] = useState(() => formatTime12(value));
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(false);
  const focused = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);

  // Follow outside changes (e.g. a saved place's suggested time) unless the person is typing.
  useEffect(() => {
    if (!focused.current) {
      setText(formatTime12(value));
      setBad(false);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function type(next: string) {
    setText(next);
    if (!next.trim()) {
      setBad(false);
      onChange("", true);
      return;
    }
    const p = parseTime(next);
    setBad(!p);
    onChange(p ? toHHMM(p) : value, !!p);
  }

  function pick(h24: number, m: number) {
    const v = toHHMM({ h: h24, m });
    setText(formatTime12(v));
    setBad(false);
    onChange(v, true);
  }

  const cur = parseTime(value || "") ?? null;
  const pm = cur ? cur.h >= 12 : false;
  const h12 = cur ? (cur.h % 12 === 0 ? 12 : cur.h % 12) : null;
  const errId = `${id}-err`;

  return (
    <div
      ref={wrap}
      className={clsx("relative", className)}
      onKeyDown={(e) => {
        // Escape closes only the picker, not the form or dialog around it.
        if (e.key === "Escape" && open) {
          // React listens on document, like the dialog, so stop the dialog's listener on the same node too.
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          setOpen(false);
        }
      }}
    >
      <Input
        id={id}
        value={text}
        inputMode="text"
        autoComplete="off"
        placeholder={placeholder}
        invalid={invalid || bad}
        aria-describedby={[bad ? errId : null, describedBy].filter(Boolean).join(" ") || undefined}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          if (!bad && value) setText(formatTime12(value)); // tidy "730pm" into "7:30 PM"
        }}
        onChange={(e) => type(e.target.value)}
        className="pr-11"
      />
      <button
        type="button"
        aria-label="Choose a time"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="absolute right-1 top-1/2 flex h-8 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-navy-100 hover:text-navy-800"
      >
        <Clock className="h-4 w-4" />
      </button>
      {bad && (
        <p id={errId} className="mt-1 text-xs font-medium text-danger" role="alert">
          Try “7pm”, “7:30am” or “19:30”.
        </p>
      )}
      {open && (
        <div role="group" aria-label="Time picker" className="absolute left-0 z-30 mt-1.5 w-[17rem] rounded-xl border border-line bg-white p-3 shadow-[var(--shadow-pop)]">
          <div className="mb-2 flex rounded-lg bg-navy-50 p-1" role="radiogroup" aria-label="Morning or afternoon" onKeyDown={rovingKeyDown}>
            {(["AM", "PM"] as const).map((x) => {
              const on = (x === "PM") === pm;
              return (
                <button
                  key={x}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => pick(((h12 ?? 9) % 12) + (x === "PM" ? 12 : 0), cur?.m ?? 0)}
                  className={clsx("flex-1 rounded-md py-1.5 text-sm font-semibold", on ? "bg-navy-900 text-white" : "text-slate-600 hover:text-navy-900")}
                >
                  {x}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-6 gap-1" role="group" aria-label="Hour">
            {HOURS.map((h) => (
              <button
                key={h}
                type="button"
                aria-pressed={h === h12}
                onClick={() => pick((h % 12) + (pm ? 12 : 0), cur?.m ?? 0)}
                className={clsx("h-9 rounded-lg text-sm font-semibold tabular", h === h12 ? "bg-navy-900 text-white" : "text-navy-900 hover:bg-navy-100")}
              >
                {h}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1" role="group" aria-label="Minutes">
            {MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={cur?.m === m}
                onClick={() => {
                  pick(cur ? cur.h : pm ? 12 : 9, m);
                  setOpen(false);
                }}
                className={clsx("h-9 rounded-lg text-sm font-semibold tabular", cur?.m === m ? "bg-navy-900 text-white" : "text-navy-900 hover:bg-navy-100")}
              >
                :{String(m).padStart(2, "0")}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">Or just type it, e.g. 7:40pm.</p>
        </div>
      )}
    </div>
  );
}

const QUICK = [30, 60, 90, 120, 180];

/** Duration with one-tap presets and free text ("1h 30m", "45 min", "2.5h"). */
export function DurationField({ id, value, onChange, invalid, max = 1440 }: { id: string; value: number; onChange: (minutes: number | null) => void; invalid?: boolean; max?: number }) {
  const [text, setText] = useState(() => minutesToLabel(value));
  const [bad, setBad] = useState(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) {
      setText(minutesToLabel(value));
      setBad(false);
    }
  }, [value]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick durations">
        {QUICK.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={value === m}
            onClick={() => {
              setBad(false);
              setText(minutesToLabel(m));
              onChange(m);
            }}
            className={clsx("min-h-9 rounded-full border px-3 text-[13px] font-semibold", value === m ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-white text-slate-700 hover:border-navy-300")}
          >
            {minutesToLabel(m)}
          </button>
        ))}
      </div>
      <Input
        id={id}
        value={text}
        invalid={invalid || bad}
        placeholder="e.g. 1h 30m"
        aria-label="Duration"
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          if (!bad) setText(minutesToLabel(value));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const m = parseDuration(e.target.value);
          const ok = m != null && m >= 5 && m <= max;
          setBad(!ok && !!e.target.value.trim());
          onChange(ok ? m : null);
        }}
      />
    </div>
  );
}
