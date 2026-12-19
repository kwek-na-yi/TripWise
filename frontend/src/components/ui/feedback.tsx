"use client";

import { clsx } from "clsx";
import { AlertTriangle, Inbox, Loader2, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./button";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("h-5 w-5 animate-spin text-navy-400", className)} aria-label="Loading" />;
}

export function LoadingState({ label = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <div className={clsx("flex flex-col items-center justify-center gap-3 py-16 text-sm text-muted", className)} role="status">
      <Spinner />
      {label}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-lg bg-navy-100", className)} />;
}

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx("flex flex-col items-center justify-center px-6 py-14 text-center animate-fade-in", className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-navy-100 text-navy-600 [&_svg]:h-6 [&_svg]:w-6">{icon ?? <Inbox />}</div>
      <h3 className="text-base font-semibold text-navy-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message?: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={clsx("flex flex-col items-center justify-center px-6 py-14 text-center", className)} role="alert">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-danger-soft text-danger">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-navy-900">Something went wrong</h3>
      <p className="mt-1 max-w-sm text-sm text-muted">{message ?? "We couldn't load this content."}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-5" onClick={onRetry} icon={<RotateCw className="h-4 w-4" />}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Notice({ tone = "info", title, children, icon, className }: { tone?: "info" | "warning" | "danger" | "success"; title?: ReactNode; children?: ReactNode; icon?: ReactNode; className?: string }) {
  const tones = {
    info: "bg-navy-50 border-navy-200 text-navy-800",
    warning: "bg-warning-soft border-warning-bright/30 text-[#7a4a07]",
    danger: "bg-danger-soft border-danger/25 text-[#8f2a27]",
    success: "bg-success-soft border-success/25 text-[#0f5c40]",
  };
  return (
    <div className={clsx("flex gap-3 rounded-xl border px-4 py-3 text-sm leading-6", tones[tone], className)} role={tone === "danger" ? "alert" : undefined}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div>
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={clsx(title && "mt-0.5")}>{children}</div>}
      </div>
    </div>
  );
}
