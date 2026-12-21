"use client";

import { clsx } from "clsx";
import { ChevronDown, Eye, EyeOff } from "lucide-react";
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { revealInStrip } from "@/lib/reveal";
import { rovingKeyDown, rovingTabIndex } from "@/lib/roving";

const control =
  "w-full min-h-10 rounded-[var(--radius-control)] border border-line-strong bg-white px-3 py-2 text-sm text-ink placeholder:text-slate-400 shadow-[0_1px_1px_rgb(16_29_53/0.03)] transition-colors hover:border-navy-300 focus:border-navy-500 focus:outline-none focus:ring-4 focus:ring-navy-100 disabled:cursor-not-allowed disabled:bg-navy-50 disabled:text-muted";

export function Field({ label, error, hint, children, htmlFor, className, required, optional }: { label?: ReactNode; error?: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; className?: string; required?: boolean; optional?: boolean }) {
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="flex items-baseline gap-1 text-[13px] font-semibold text-ink">
          {label}
          {required && (
            <span className="text-danger" aria-hidden="true">
              *
            </span>
          )}
          {optional && <span className="font-normal text-muted">(optional)</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ className, invalid, ...rest }, ref) {
  return <input ref={ref} className={clsx(control, invalid && "border-danger hover:border-danger focus:border-danger focus:ring-danger-soft", className)} aria-invalid={invalid || undefined} {...rest} />;
});

/** A password field with a show/hide button, so a long password can be checked before sending. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { invalid?: boolean }>(function PasswordInput({ className, ...rest }, ref) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={shown ? "text" : "password"} className={clsx("pr-11", className)} {...rest} />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label="Show password"
        aria-pressed={shown}
        title={shown ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[var(--radius-control)] text-muted transition-colors hover:text-navy-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy-600"
      >
        {shown ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select({ className, invalid, children, ...rest }, ref) {
  return (
    <select
      ref={ref}
      className={clsx(
        control,
        "appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2364748b%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:14px] bg-[right_0.75rem_center] bg-no-repeat pr-9",
        invalid && "border-danger",
        className,
      )}
      aria-invalid={invalid || undefined}
      {...rest}
    >
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ className, invalid, ...rest }, ref) {
  return <textarea ref={ref} className={clsx(control, "min-h-[88px] resize-y", invalid && "border-danger", className)} aria-invalid={invalid || undefined} {...rest} />;
});

export function Checkbox({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className={clsx("inline-flex min-h-8 cursor-pointer items-center gap-2.5 text-sm text-ink", className)}>
      <input type="checkbox" className="h-4 w-4 shrink-0 rounded border-line-strong accent-navy-700" {...rest} />
      {label}
    </label>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-[#8f2a27]" role="alert">
      {message}
    </div>
  );
}

/** Single-choice picker (radio semantics; there are no tab panels). */
export function SegmentedControl<T extends string>({ value, onChange, options, className, "aria-label": ariaLabel, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string; "aria-label"?: string; size?: "sm" | "md" }) {
  return (
    <div className={clsx("inline-flex max-w-full overflow-x-auto rounded-[var(--radius-control)] bg-navy-100/80 p-1 scrollbar-none", className)} role="radiogroup" aria-label={ariaLabel} onKeyDown={rovingKeyDown}>
      {options.map((o) => (
        <button
          key={o.value}
          ref={value === o.value ? revealInStrip : undefined}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          tabIndex={rovingTabIndex(value === o.value || (!options.some((x) => x.value === value) && o === options[0]))}
          onClick={() => onChange(o.value)}
          className={clsx(
            "shrink-0 rounded-md font-semibold transition-colors",
            size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-[13px]",
            value === o.value ? "bg-white text-navy-900 shadow-[var(--shadow-card)]" : "text-slate-600 hover:text-navy-900",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A titled group of related fields inside a form. */
export function FormSection({ title, description, children, className, step }: { title: ReactNode; description?: ReactNode; children: ReactNode; className?: string; step?: number }) {
  return (
    <section className={clsx("flex flex-col gap-4", className)}>
      <div className="flex items-center gap-2.5">
        {step !== undefined && <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{step}</span>}
        <div>
          <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
          {description && <p className="text-xs text-muted">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Progressive disclosure for optional or advanced fields. */
export function Disclosure({ label, children, defaultOpen = false, className, badge }: { label: ReactNode; children: ReactNode; defaultOpen?: boolean; className?: string; badge?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={clsx("rounded-[var(--radius-control)] border border-line", className)}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-control)] px-4 py-3 text-left text-sm font-semibold text-navy-800 hover:bg-navy-50">
        <span className="flex items-center gap-2">
          {label}
          {badge}
        </span>
        <ChevronDown className={clsx("h-4 w-4 text-muted transition-transform", open && "rotate-180")} />
      </button>
      <div id={id} hidden={!open} className="border-t border-line px-4 py-4">
        {children}
      </div>
    </div>
  );
}
