import { clsx } from "clsx";

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="10" fill="#1c3154" />
      <rect x="0.5" y="0.5" width="39" height="39" rx="9.5" fill="none" stroke="#6c91c7" strokeOpacity="0.35" />
      <path d="M11 25.5c4.5-1.2 8.2-4.9 9.6-9.6l.9-3 1 3c1.4 4.7 5 8.4 9.6 9.6" fill="none" stroke="#6c91c7" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="28.5" r="2.2" fill="#f0bfa6" />
    </svg>
  );
}

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className={clsx("text-lg font-bold tracking-tight", light ? "text-white" : "text-navy-900")}>
        TripWise<span className={light ? "text-navy-300" : "text-navy-500"}> AI</span>
      </span>
    </span>
  );
}
