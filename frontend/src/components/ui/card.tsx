import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

/*
 * Typography scale (used across the app):
 *   Page title     24px → 28px, semibold, navy-900       (PageHeader)
 *   Section title  17px, semibold, navy-900              (SectionTitle)
 *   Card title     15px, semibold, ink                   (CardHeader)
 *   Body           14px, ink                             (default)
 *   Metadata       13px / 12px, muted                    (subtitle, hints)
 *   Money          tabular numerals, semibold            (Stat, Money)
 */

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={clsx("rounded-[var(--radius-card)] border border-line bg-white shadow-[var(--shadow-card)]", className)} {...rest} />;
}

export function CardHeader({ title, subtitle, action, className, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <div className={clsx("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5", className)}>
      <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-3">
        {icon && <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-600 [&_svg]:h-4 [&_svg]:w-4">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold leading-6 text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={clsx("p-5", className)} {...rest} />;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between animate-fade-up">
      {/* The title takes the spare room but never less than 16rem, so the actions sit in one row
          when they fit and wrap (instead of squeezing the title) when they don't. */}
      <div className="min-w-0 sm:min-w-64 sm:flex-1">
        {eyebrow && <div className="mb-1 text-[13px] font-medium text-navy-500">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px] sm:leading-9">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx("mb-3 flex items-center justify-between gap-3", className)}>
      <h2 className="text-[17px] font-semibold text-navy-900">{children}</h2>
      {action}
    </div>
  );
}
