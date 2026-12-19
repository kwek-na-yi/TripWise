import { clsx } from "clsx";

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#182a4d" />
      <path d="M11 25.5c4.5-1.2 8.2-4.9 9.6-9.6l.9-3 1 3c1.4 4.7 5 8.4 9.6 9.6" fill="none" stroke="#f2b89e" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="28.5" r="2.2" fill="#fbf7f0" />
    </svg>
  );
}

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className={clsx("font-display text-xl font-semibold tracking-tight", light ? "text-cream-50" : "text-navy-900")}>
        TripWise<span className="text-peach-400"> AI</span>
      </span>
    </span>
  );
}
