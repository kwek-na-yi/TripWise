"use client";

import Link from "next/link";
import { clsx } from "clsx";
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";

/**
 * primary   – the main action on a page or dialog (navy)
 * secondary – neutral actions (white, bordered)
 * accent    – highlighted secondary action (soft blue)
 * ghost     – low-emphasis, toolbar-style actions
 * danger    – destructive confirmation
 * `peach` is kept as an alias of `accent` for backwards compatibility.
 */
type Variant = "primary" | "secondary" | "accent" | "ghost" | "danger" | "peach";
type Size = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-semibold transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-400 [&_svg]:shrink-0";

const variants: Record<Variant, string> = {
  primary: "bg-navy-900 text-white hover:bg-navy-800 active:bg-navy-950 shadow-[var(--shadow-card)]",
  secondary: "bg-white text-navy-800 border border-line-strong hover:bg-navy-50 hover:border-navy-300 shadow-[var(--shadow-card)]",
  accent: "bg-navy-100 text-navy-800 hover:bg-navy-200",
  peach: "bg-navy-100 text-navy-800 hover:bg-navy-200",
  ghost: "text-navy-700 hover:bg-navy-100/70 hover:text-navy-900",
  danger: "bg-danger text-white hover:bg-[#a93531] shadow-[var(--shadow-card)]",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] [&_svg]:h-4 [&_svg]:w-4",
  md: "h-10 px-4 text-sm [&_svg]:h-4 [&_svg]:w-4",
  lg: "h-11 px-5 text-[15px] [&_svg]:h-[18px] [&_svg]:w-[18px]",
  icon: "h-10 w-10 [&_svg]:h-[18px] [&_svg]:w-[18px]",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return clsx(base, variants[variant], sizes[size], className);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({ variant = "primary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Loader2 className="animate-spin" /> : icon}
      {children}
    </button>
  );
}

interface ButtonLinkProps extends ComponentProps<typeof Link> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
}

export function ButtonLink({ variant = "primary", size = "md", icon, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={buttonClass(variant, size, className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}
